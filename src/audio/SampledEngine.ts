import { EngineEventName } from "./EngineEventDetector";
import { parseEngineBank } from "./EngineLayerMixer";
import type { EngineMessage } from "./engine.worklet";
import { loadSampleBank } from "./loadSampleBank";
import workletUrl from "./engine.worklet.ts?worker&url";

/** Constante de tempo do nível geral do motor (s) */
const GAIN_TIME = 0.06;

/**
 * Motor por amostras no Web Audio (ADR-0007): carrega cada banco uma vez, sob demanda, e o entrega ao `EngineSynth`,
 * que roda na thread de áudio. Sai em dois canais: o motor inteiro e o que só sai pelo escapamento. Até o banco ficar pronto, o motor fica mudo. O AudioWorklet exige contexto seguro
 * (HTTPS ou localhost); sem ele o motor também fica mudo.
 */
export default class SampledEngine {
	private readonly ready = new Set<string>();
	private readonly requested = new Set<string>();
	private readonly output: GainNode;
	private module: Promise<void> | null = null;
	private node: AudioWorkletNode | null = null;
	private rpm: AudioParam | null = null;
	private load: AudioParam | null = null;
	private activeUrl: string | null = null;
	/** Último nível pedido */
	private gain = 0;
	private disposed = false;

	constructor(
		private readonly context: AudioContext,
		destination: AudioNode,
	) {
		this.output = context.createGain();
		this.output.gain.value = 0;
		this.output.connect(destination);
	}

	/**
	 * Banco a tocar, chamado por quadro: carrega na primeira vez e, quando pronto, começa pela partida
	 * @returns true no quadro em que o banco passou a tocar
	 */
	select(url: string): boolean {
		if (url === this.activeUrl) return false;
		if (!this.ready.has(url)) {
			this.request(url);
			return false;
		}
		this.activeUrl = url;
		this.post({ type: "select", url });
		this.play("start", 0);
		return true;
	}

	/**
	 * @param rpm rotação do motor (rpm)
	 * @param load carga do motor (0–1)
	 * @param gain nível do motor (0–1)
	 */
	update(rpm: number, load: number, gain: number): void {
		if (!this.rpm || !this.load) return;
		this.rpm.value = rpm;
		this.load.value = load;
		const target = this.activeUrl ? gain : 0;
		if (target === this.gain) return;
		this.gain = target;
		this.output.gain.setTargetAtTime(target, this.context.currentTime, GAIN_TIME);
	}

	/** Toca o evento na rotação dada (a partida, na rotação gravada) */
	play(name: EngineEventName | "start", rpm: number): void {
		this.post({ type: "play", name, rpm });
	}

	dispose(): void {
		this.disposed = true;
		this.node?.port.close();
		this.node?.disconnect();
		this.node = null;
		this.output.disconnect();
	}

	private post(message: EngineMessage, transfer: Transferable[] = []): void {
		this.node?.port.postMessage(message, transfer);
	}

	private request(url: string): void {
		if (this.requested.has(url)) return;
		this.requested.add(url);
		this.loadBank(url).catch((error: unknown) => {
			console.warn(`Banco de motor ${url} indisponível; motor sem som`, error);
		});
	}

	/** Carrega o banco e o envia à thread de áudio */
	private async loadBank(url: string): Promise<void> {
		this.module ??= this.createNode();
		const { bank, buffer } = await loadSampleBank(this.context, url, parseEngineBank);
		await this.module;
		if (this.disposed) return;
		const samples = buffer.getChannelData(0).slice();
		this.post({ type: "bank", url, bank, samples }, [samples.buffer]);
		this.ready.add(url);
	}

	private async createNode(): Promise<void> {
		await this.context.audioWorklet.addModule(workletUrl);
		if (this.disposed) return;
		const node = new AudioWorkletNode(this.context, "engine", { numberOfInputs: 0, outputChannelCount: [2] });
		node.connect(this.output);
		this.node = node;
		this.rpm = node.parameters.get("rpm")!;
		this.load = node.parameters.get("load")!;
	}
}
