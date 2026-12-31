import { VehicleDefinition } from "../data/vehicles/types";
import { PhysicsBody } from "../physics/PhysicsWorld";
import { VehicleTelemetry } from "../vehicle/VehicleTelemetry";
import BodyContactSampler from "./BodyContactSampler";
import ContactImpactDetector, { ContactEventSource } from "./ContactImpactDetector";
import EngineEventDetector from "./EngineEventDetector";
import SampledEngine from "./SampledEngine";
import surfaceWorkletUrl from "./surface.worklet.ts?worker&url";
import { computeVehicleSound, createVehicleSoundParams, VehicleSoundParams } from "./vehicleSound";

/** O que o áudio lê do veículo */
export interface VehicleAudioSource {
	getTelemetry(): Readonly<VehicleTelemetry>;
	getDefinition(): Readonly<VehicleDefinition>;
	readonly physics: { readonly chassisBody: PhysicsBody };
}

const ENGINE_BUS_GAIN = 0.5;
const SURFACE_BUS_GAIN = 0.4;
/** Nível do motor por amostras (o banco guarda a dinâmica da gravação: lenta baixa, carga alta) */
const SAMPLED_ENGINE_GAIN = 1;
/** Sons de fora ouvidos na cabine: corte dos agudos (Hz) e nível; ao ar livre, sem filtro */
const CABIN = { cutoff: 1500, gain: 0.6 };
const OUTSIDE = { cutoff: 20000, gain: 1 };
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
/** Duração da amostra de som ao mexer num volume com o jogo pausado (ms) */
const PREVIEW_TIME = 1200;
/** Batida que abaixa o motor por um instante: quanto (fração, na mais forte) e constantes de tempo (s) */
const DUCK = { depth: 0.6, hold: 0.12, attack: 0.008, release: 0.35 };
/** Constante de tempo da passagem entre cabine e exterior (s) */
const CABIN_TIME = 0.05;

/**
 * Áudio do veículo em Web Audio, em dois barramentos: o motor (SampledEngine e EngineEventDetector) com o próprio
 * compressor, e os sons de fora (pneus, piso e vento, no SurfaceSynth), abafados na câmera interna. Separados, um pneu
 * cantando não abaixa o motor. As batidas (BodyContactSampler) chegam pela estrutura e soam iguais dentro e fora. A síntese roda na thread de áudio; aqui só se passam parâmetros por quadro.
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
	private interior = false;
	private masterBus!: GainNode;
	private engineBus!: GainNode;
	private engineDuck!: GainNode;
	private surfaceBus!: GainNode;
	private surfaceVolume!: GainNode;
	private cabinFilter!: BiquadFilterNode;
	private surface: AudioWorkletNode | null = null;
	/** Parâmetro do worklet e o campo de `params` que o alimenta */
	private surfaceParams: { param: AudioParam; name: keyof VehicleSoundParams }[] = [];
	private sampledEngine: SampledEngine | null = null;
	private body: BodyContactSampler | null = null;

	private readonly params = createVehicleSoundParams();
	private definition: Readonly<VehicleDefinition> | null = null;
	private readonly impacts = new ContactImpactDetector();
	private readonly engineEvents = new EngineEventDetector();

	private readonly startBound = () => this.start();
	private readonly visibilityBound = () => this.applySuspension();

	constructor(
		private readonly vehicle: VehicleAudioSource,
		private readonly contacts: ContactEventSource,
	) {
		window.addEventListener("keydown", this.startBound);
		window.addEventListener("pointerdown", this.startBound);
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

	/** Câmera dentro da cabine: abafa os sons de fora */
	setInterior(interior: boolean): void {
		if (interior === this.interior) return;
		this.interior = interior;
		if (this.context) this.applyCabin(CABIN_TIME);
	}

	update(deltaTime: number): void {
		const context = this.context;
		if (!context || context.state !== "running") return;
		const impact = this.impacts.update(this.contacts, this.vehicle.physics.chassisBody, deltaTime);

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
		for (const { param, name } of this.surfaceParams) param.value = this.params[name];
		if (impact > 0) this.duckEngine(this.body!.hit(impact));
		this.body!.setScrape(this.impacts.scrape);
	}

	dispose(): void {
		window.clearTimeout(this.previewTimer);
		window.clearTimeout(this.suspendTimer);
		window.removeEventListener("keydown", this.startBound);
		window.removeEventListener("pointerdown", this.startBound);
		document.removeEventListener("visibilitychange", this.visibilityBound);
		this.surface?.disconnect();
		this.surface = null;
		this.surfaceParams = [];
		this.sampledEngine?.dispose();
		this.sampledEngine = null;
		this.body?.dispose();
		this.body = null;
		void this.context?.close();
		this.context = null;
	}

	private start(): void {
		if (this.context) {
			this.applySuspension();
			return;
		}
		const context = new AudioContext(CONTEXT_OPTIONS);
		this.context = context;
		window.removeEventListener("pointerdown", this.startBound);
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
			void context.resume();
			this.applyVolumes();
		}
	}

	private get silent(): boolean {
		return this.muted || document.hidden || (this.paused && this.previewTimer === 0);
	}

	/** O ouvido percebe o volume pelo quadrado da amplitude, aproximadamente */
	private applyVolumes(): void {
		const now = this.context!.currentTime;
		const { master, engine, surface } = this.volumes;
		if (!this.silent) this.masterBus.gain.setTargetAtTime(master * master, now, FADE_TIME);
		this.engineBus.gain.setTargetAtTime(engine * engine, now, FADE_TIME);
		this.surfaceVolume.gain.setTargetAtTime(surface * surface, now, FADE_TIME);
	}

	private build(context: AudioContext): void {
		this.masterBus = context.createGain();
		this.masterBus.gain.value = 0;
		this.masterBus.connect(context.destination);
		// o volume do motor vem depois do compressor, para não mudar o timbre
		this.engineBus = context.createGain();
		this.engineDuck = context.createGain();
		this.engineBus.connect(this.engineDuck).connect(this.masterBus);
		const compressor = context.createDynamicsCompressor();
		compressor.connect(this.engineBus);
		const engineInput = context.createGain();
		engineInput.gain.value = ENGINE_BUS_GAIN;
		engineInput.connect(compressor);
		this.sampledEngine = new SampledEngine(context, engineInput);

		this.surfaceVolume = context.createGain();
		this.surfaceVolume.connect(this.masterBus);
		this.body = new BodyContactSampler(context, this.surfaceVolume);
		this.surfaceBus = context.createGain();
		this.surfaceBus.connect(this.surfaceVolume);
		this.cabinFilter = context.createBiquadFilter();
		this.cabinFilter.type = "lowpass";
		this.cabinFilter.Q.value = 0;
		this.cabinFilter.connect(this.surfaceBus);
		this.applyCabin(0.001);
		this.createSurface(context).catch((error: unknown) => {
			console.warn("Sons de pneus e vento indisponíveis", error);
		});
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
		const node = new AudioWorkletNode(context, "surface", { numberOfInputs: 0, outputChannelCount: [1] });
		node.connect(this.cabinFilter);
		this.surface = node;
		for (const name of Object.keys(this.params) as (keyof VehicleSoundParams)[]) {
			this.surfaceParams.push({ param: node.parameters.get(name)!, name });
		}
	}

	private applyCabin(time: number): void {
		const { cutoff, gain } = this.interior ? CABIN : OUTSIDE;
		const now = this.context!.currentTime;
		this.cabinFilter.frequency.setTargetAtTime(cutoff, now, time);
		this.surfaceBus.gain.setTargetAtTime(gain * SURFACE_BUS_GAIN, now, time);
	}
}
