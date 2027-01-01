import { EngineEventName } from "./EngineEventDetector";
import { EngineBank } from "./EngineLayerMixer";
import EngineSynth from "./EngineSynth";

/** Mensagens da página para o processador do motor */
export type EngineMessage =
	| { type: "bank"; url: string; bank: EngineBank; samples: Float32Array }
	| { type: "select"; url: string }
	| { type: "play"; name: EngineEventName | "start"; rpm: number };

// escopo do AudioWorklet, ausente da lib DOM do TypeScript
declare const sampleRate: number;
declare class AudioWorkletProcessor {
	readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void;

/** Roda o `EngineSynth` na thread de áudio: quadro lento da página não interrompe o motor */
class EngineProcessor extends AudioWorkletProcessor {
	static readonly parameterDescriptors = [
		{ name: "rpm", defaultValue: 0, minValue: 0, maxValue: 30000, automationRate: "k-rate" },
		{ name: "load", defaultValue: 0, minValue: 0, maxValue: 1, automationRate: "k-rate" },
	];
	private readonly synths = new Map<string, EngineSynth>();
	private synth: EngineSynth | undefined;

	constructor() {
		super();
		this.port.onmessage = ({ data }: MessageEvent<EngineMessage>) => {
			if (data.type === "bank") this.synths.set(data.url, new EngineSynth(data.samples, sampleRate, data.bank));
			else if (data.type === "select") this.synth = this.synths.get(data.url);
			else this.synth?.play(data.name, data.rpm);
		};
	}

	process(_inputs: Float32Array[][], [output]: Float32Array[][], parameters: Record<string, Float32Array>): boolean {
		if (!this.synth) return true;
		this.synth.rpm = parameters.rpm[0];
		this.synth.load = parameters.load[0];
		this.synth.process(output[0], output[1]);
		return true;
	}
}

registerProcessor("engine", EngineProcessor);
