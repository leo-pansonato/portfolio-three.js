import { VehicleDefinition } from "../data/vehicles/types";
import { Viewpoint } from "../camera/viewpoint";
import { PhysicsBody } from "../physics/PhysicsWorld";
import { VehicleTelemetry } from "../vehicle/VehicleTelemetry";
import AudioDelay from "./AudioDelay";
import BodyContactSampler from "./BodyContactSampler";
import CabinAcoustics from "./CabinAcoustics";
import ContactImpactDetector, { ContactEventSource } from "./ContactImpactDetector";
import EngineEventDetector from "./EngineEventDetector";
import SampledEngine from "./SampledEngine";
import SoundSource from "./SoundSource";
import SoundStage, { Hearing, SoundPose, SourceName } from "./SoundStage";
import surfaceWorkletUrl from "./surface.worklet.ts?worker&url";
import { computeVehicleSound, createVehicleSoundParams, VehicleSoundParams } from "./vehicleSound";

/** O que o áudio lê do veículo */
export interface VehicleAudioSource {
	getTelemetry(): Readonly<VehicleTelemetry>;
	getDefinition(): Readonly<VehicleDefinition>;
	readonly physics: { readonly chassisBody: PhysicsBody };
	/** Pose do carro no quadro */
	readonly chassisPose: SoundPose;
}

const ENGINE_BUS_GAIN = 0.5;
/** Motor e escapamento somam a mesma gravação: este nível devolve à câmera de trás o volume dela */
const SPLIT_GAIN = 0.8;
const SURFACE_BUS_GAIN = 0.4;
/** Nível do motor por amostras (o banco guarda a dinâmica da gravação: lenta baixa, carga alta) */
const SAMPLED_ENGINE_GAIN = 1;
/**
 * A mesma gravação soa em dois lugares: na frente, a parte mecânica e a admissão (médios e agudos); atrás, o
 * escapamento (graves). Ganhos dos graves e dos agudos (dB) e a frequência em que cada um começa (Hz).
 */
const TONES = {
	engine: { bass: [220, -8], treble: [2200, 3] },
	exhaust: { bass: [160, 2], treble: [3200, -3] },
} as const;
/** Volumes escolhidos pelo jogador (0–1) */
export interface AudioVolumes {
	master: number;
	engine: number;
	surface: number;
}

/**
 * Taxa fixa: o custo da síntese cresce com ela, e uma placa a 192 kHz pediria quatro vezes mais. `balanced` dá folga para
 * um atraso da thread de áudio, que calaria o som inteiro, não só o motor.
 */
const CONTEXT_OPTIONS: AudioContextOptions = { sampleRate: 48000, latencyHint: "balanced" };

/** Constante de tempo do volume geral ao calar e voltar (s) e espera até suspender, já em silêncio (ms) */
const FADE_TIME = 0.025;
const SUSPEND_DELAY = 150;
/** Pausa que esvazia a fila de som do Safari (ms) */
const RESYNC_TIME = 80;
/** Duração da amostra de som ao mexer num volume com o jogo pausado (ms) */
const PREVIEW_TIME = 1200;
/** Batida que abaixa o motor por um instante: quanto (fração, na mais forte) e constantes de tempo (s) */
const DUCK = { depth: 0.6, hold: 0.12, attack: 0.008, release: 0.35 };

/**
 * Áudio do veículo em Web Audio, em dois barramentos: o motor (SampledEngine e EngineEventDetector) com o próprio
 * compressor, e pneus, piso e vento (SurfaceSynth). Separados, um pneu cantando não abaixa o motor. Cada som sai do seu
 * lugar no carro (SoundStage): motor na frente, escapamento atrás, pneus em cada eixo. A câmera muda o nível, o lado e o
 * abafamento de cada um, e a cabine tem acústica própria (CabinAcoustics). As batidas (BodyContactSampler) chegam pela
 * estrutura: só o lado muda. A síntese roda na thread de áudio; aqui só se passam parâmetros por quadro.
 * O `AudioContext` só nasce no primeiro gesto (política de autoplay).
 */
export default class VehicleAudio {
	private context: AudioContext | null = null;
	private muted = false;
	private paused = false;
	/** Som liberado na pausa por um instante, para ouvir o volume escolhido */
	private previewTimer = 0;
	private suspendTimer = 0;
	private readonly volumes: AudioVolumes = { master: 1, engine: 1, surface: 1 };
	private viewpoint: Viewpoint = "outside";
	private masterBus!: GainNode;
	private engineBus!: GainNode;
	private engineDuck!: GainNode;
	private surfaceVolume!: GainNode;
	private bodyVolume!: GainNode;
	private cabin!: CabinAcoustics;
	private sources: Record<SourceName, SoundSource> | null = null;
	/** Vento e piso */
	private air!: SoundSource;
	private surface: AudioWorkletNode | null = null;
	/** Parâmetro do worklet e o campo de `params` que o alimenta */
	private surfaceParams: { param: AudioParam; name: keyof VehicleSoundParams; sent: number }[] = [];
	private sampledEngine: SampledEngine | null = null;
	private body: BodyContactSampler | null = null;

	/** Dispositivo já aberto; vira `context` no primeiro toque */
	private device: AudioContext | null = null;

	private readonly params = createVehicleSoundParams();
	private definition: Readonly<VehicleDefinition> | null = null;
	private readonly stage = new SoundStage();
	private readonly hearing: Hearing = { gain: 0, cutoff: 0, pan: 0 };
	/** Só no Safari e nos navegadores do iPhone, que têm o mesmo motor: nos outros, um engasgo não deixa atraso */
	private readonly delay = navigator.vendor.startsWith("Apple") ? new AudioDelay() : null;
	private resyncTimer = 0;
	/** Batida nova neste quadro (0–1), com ou sem som */
	impact = 0;
	private readonly impacts = new ContactImpactDetector();
	private readonly engineEvents = new EngineEventDetector();

	private readonly startBound = () => this.start();
	private readonly visibilityBound = () => this.applySuspension();

	constructor(
		private readonly vehicle: VehicleAudioSource,
		private readonly contacts: ContactEventSource,
		/** A câmera: é dela que se ouve */
		private readonly listener: SoundPose,
	) {
		window.addEventListener("keydown", this.startBound);
		window.addEventListener("pointerdown", this.startBound);
		// no toque, só ao levantar o dedo o navegador libera o som
		window.addEventListener("pointerup", this.startBound);
		document.addEventListener("visibilitychange", this.visibilityBound);
	}

	setMuted(muted: boolean): void {
		if (muted === this.muted) return;
		this.muted = muted;
		this.applySuspension();
	}

	/** Pausa do jogo: some em vez de cortar */
	setPaused(paused: boolean): void {
		if (paused === this.paused) return;
		this.paused = paused;
		this.stopPreview();
		this.applySuspension();
	}

	/** Volumes de 0 a 1; na pausa, deixa ouvir o resultado por um instante */
	setVolumes(volumes: Readonly<AudioVolumes>): void {
		Object.assign(this.volumes, volumes);
		if (!this.context) return;
		this.applyVolumes();
		if (!this.paused) return;
		window.clearTimeout(this.previewTimer);
		this.previewTimer = window.setTimeout(() => {
			this.stopPreview();
			this.applySuspension();
		}, PREVIEW_TIME);
		this.applySuspension();
	}

	private stopPreview(): void {
		window.clearTimeout(this.previewTimer);
		this.previewTimer = 0;
	}

	/** De onde o jogador vê o carro: decide a acústica */
	setViewpoint(viewpoint: Viewpoint): void {
		this.viewpoint = viewpoint;
	}

	update(deltaTime: number): void {
		const context = this.context;
		const impact = (this.impact = this.impacts.update(this.contacts, this.vehicle.physics.chassisBody, deltaTime));
		if (!context || context.state !== "running") return;
		if (this.delay?.update(performance.now() / 1000, context.currentTime)) this.resync(context);

		const definition = this.vehicle.getDefinition();
		const telemetry = this.vehicle.getTelemetry();
		const sampled = this.sampledEngine!;
		if (definition !== this.definition) {
			// troca de veículo: o motor novo dá partida
			if (this.definition) sampled.play("start", 0);
			this.definition = definition;
			this.engineEvents.reset(telemetry.gear);
		}

		if (sampled.select(definition.sound.engineBank)) this.engineEvents.reset(telemetry.gear);
		const rpm = telemetry.engineRpm;
		const load = telemetry.engineLoad;
		sampled.update(rpm, load, SAMPLED_ENGINE_GAIN);
		const event = this.engineEvents.update(deltaTime, telemetry.gear, rpm, load);
		if (event) sampled.play(event, rpm);

		computeVehicleSound(telemetry, definition, this.params);
		for (const surface of this.surfaceParams) {
			const value = this.params[surface.name];
			if (value !== surface.sent) surface.param.value = surface.sent = value;
		}
		this.stage.update(this.listener, this.vehicle.chassisPose, definition.physics.size.x, this.viewpoint);
		this.placeSources();
		if (impact > 0) this.duckEngine(this.body!.hit(impact, this.stage.panTo(this.impacts.impactPoint)));
		this.body!.setScrape(this.impacts.scrape, this.stage.panTo(this.impacts.scrapePoint));
	}

	private placeSources(): void {
		const { stage, hearing, sources } = this;
		for (const name in sources) {
			sources[name as SourceName].place(stage.hear(name as SourceName, hearing));
		}
		this.air.place(stage.hearAir(hearing));
		this.cabin.enclosed = this.viewpoint === "cabin";
	}

	dispose(): void {
		window.clearTimeout(this.previewTimer);
		window.clearTimeout(this.suspendTimer);
		window.clearTimeout(this.resyncTimer);
		window.removeEventListener("keydown", this.startBound);
		window.removeEventListener("pointerdown", this.startBound);
		window.removeEventListener("pointerup", this.startBound);
		document.removeEventListener("visibilitychange", this.visibilityBound);
		this.surface?.disconnect();
		this.surface = null;
		this.surfaceParams = [];
		this.sampledEngine?.dispose();
		this.sampledEngine = null;
		this.body?.dispose();
		this.body = null;
		void this.device?.close();
		this.device = this.context = null;
	}

	/** Abre o dispositivo de som durante a abertura: no primeiro toque, travaria a imagem por ~90 ms */
	prepare(): void {
		this.device ??= new AudioContext(CONTEXT_OPTIONS);
	}

	/** Liga o som; só vale dentro de um toque, tecla ou botão do jogador */
	start(): void {
		if (this.context) {
			// o navegador também o interrompe sozinho: uma ligação, outro aplicativo
			if (this.context.state !== "running") this.applySuspension();
			return;
		}
		this.prepare();
		const context = this.device!;
		this.context = context;
		// só dentro do toque do jogador o navegador deixa o som começar
		void context.resume();
		this.build(context);
		this.applySuspension();
	}

	private applySuspension(): void {
		const context = this.context;
		if (!context) return;
		window.clearTimeout(this.suspendTimer);
		if (this.silent) {
			this.masterBus.gain.setTargetAtTime(0, context.currentTime, FADE_TIME);
			this.suspendTimer = window.setTimeout(() => void context.suspend(), SUSPEND_DELAY);
		} else {
			if (context.state !== "running") this.delay?.reset(performance.now() / 1000);
			void context.resume();
			this.applyVolumes();
		}
	}

	/** Atraso do som em relação à imagem (ms); null onde não se acumula */
	get delayMs(): number | null {
		return this.delay && this.context ? 1000 * this.delay.seconds : null;
	}

	/** Esvazia a fila de som pronto: parar e voltar é o único jeito que o navegador oferece */
	private resync(context: AudioContext): void {
		this.delay!.reset(performance.now() / 1000);
		window.clearTimeout(this.resyncTimer);
		void context.suspend();
		this.resyncTimer = window.setTimeout(() => this.applySuspension(), RESYNC_TIME);
	}

	private get silent(): boolean {
		return this.muted || document.hidden || (this.paused && this.previewTimer === 0);
	}

	/** O ouvido percebe o volume pelo quadrado da amplitude, aproximadamente */
	private applyVolumes(): void {
		const now = this.context!.currentTime;
		const { master, engine, surface } = this.volumes;
		if (!this.silent) this.masterBus.gain.setTargetAtTime(master * master, now, FADE_TIME);
		this.engineBus.gain.setTargetAtTime(engine * engine * SPLIT_GAIN, now, FADE_TIME);
		this.surfaceVolume.gain.setTargetAtTime(surface * surface * SURFACE_BUS_GAIN, now, FADE_TIME);
		this.bodyVolume.gain.setTargetAtTime(surface * surface, now, FADE_TIME);
	}

	private build(context: AudioContext): void {
		this.masterBus = context.createGain();
		this.masterBus.gain.value = 0;
		this.masterBus.connect(context.destination);
		this.cabin = new CabinAcoustics(context, this.masterBus);
		// o volume do motor vem depois do compressor, para não mudar o timbre
		this.engineBus = context.createGain();
		this.engineDuck = context.createGain();
		this.engineBus.connect(this.engineDuck).connect(this.cabin.input);
		const compressor = context.createDynamicsCompressor();
		const engineInput = context.createGain();
		engineInput.gain.value = ENGINE_BUS_GAIN;
		engineInput.connect(compressor);
		this.sampledEngine = new SampledEngine(context, engineInput);

		this.surfaceVolume = context.createGain();
		this.surfaceVolume.connect(this.cabin.input);
		this.bodyVolume = context.createGain();
		this.bodyVolume.connect(this.masterBus);
		this.body = new BodyContactSampler(context, this.bodyVolume);

		this.sources = {
			engine: new SoundSource(context, this.engineBus),
			exhaust: new SoundSource(context, this.engineBus),
			frontTires: new SoundSource(context, this.surfaceVolume),
			rearTires: new SoundSource(context, this.surfaceVolume),
		};
		this.air = new SoundSource(context, this.surfaceVolume);
		// os estalos, no segundo canal, só saem pelo escapamento
		const channels = context.createChannelSplitter(2);
		compressor.connect(channels);
		const exhaust = this.createTone(context, TONES.exhaust, this.sources.exhaust);
		channels.connect(this.createTone(context, TONES.engine, this.sources.engine), 0);
		channels.connect(exhaust, 0);
		channels.connect(exhaust, 1);
		this.createSurface(context).catch((error: unknown) => {
			console.warn("Sons de pneus e vento indisponíveis", error);
		});
	}

	/** Reforço de graves e agudos diante de uma fonte; devolve a entrada */
	private createTone(
		context: AudioContext,
		tone: (typeof TONES)[keyof typeof TONES],
		source: SoundSource,
	): AudioNode {
		const bass = context.createBiquadFilter();
		bass.type = "lowshelf";
		[bass.frequency.value, bass.gain.value] = tone.bass;
		const treble = context.createBiquadFilter();
		treble.type = "highshelf";
		[treble.frequency.value, treble.gain.value] = tone.treble;
		bass.connect(treble).connect(source.input);
		return bass;
	}

	/** @param level nível da batida (cerca de 0–1) */
	private duckEngine(level: number): void {
		const { depth, hold, attack, release } = DUCK;
		const now = this.context!.currentTime;
		const { gain } = this.engineDuck;
		gain.cancelScheduledValues(now);
		gain.setTargetAtTime(1 - depth * Math.min(1, level) ** 2, now, attack);
		gain.setTargetAtTime(1, now + hold, release);
	}

	private async createSurface(context: AudioContext): Promise<void> {
		await context.audioWorklet.addModule(surfaceWorkletUrl);
		if (context !== this.context) return;
		const node = new AudioWorkletNode(context, "surface", {
			numberOfInputs: 0,
			numberOfOutputs: 3,
			outputChannelCount: [1, 1, 1],
		});
		[this.sources!.frontTires, this.sources!.rearTires, this.air].forEach(({ input }, output) =>
			node.connect(input, output),
		);
		this.surface = node;
		for (const name of Object.keys(this.params) as (keyof VehicleSoundParams)[]) {
			this.surfaceParams.push({ param: node.parameters.get(name)!, name, sent: NaN });
		}
	}
}
