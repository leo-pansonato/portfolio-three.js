import SurfaceSynth from "./SurfaceSynth";
import { createVehicleSoundParams, VehicleSoundParams } from "./vehicleSound";

// escopo do AudioWorklet, ausente da lib DOM do TypeScript
declare const sampleRate: number;
declare class AudioWorkletProcessor {
	readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void;

const PARAMETERS = Object.keys(createVehicleSoundParams()) as (keyof VehicleSoundParams)[];

/** Roda o `SurfaceSynth` na thread de áudio; cada mensagem é a intensidade (0–1) de uma batida */
class SurfaceProcessor extends AudioWorkletProcessor {
	static readonly parameterDescriptors = PARAMETERS.map((name) => ({
		name,
		defaultValue: 0,
		automationRate: "k-rate",
	}));
	private readonly synth = new SurfaceSynth(sampleRate, 1 + Math.floor(Math.random() * 1e9));

	constructor() {
		super();
		this.port.onmessage = ({ data }: MessageEvent<number>) => this.synth.hit(data);
	}

	process(_inputs: Float32Array[][], [output]: Float32Array[][], parameters: Record<string, Float32Array>): boolean {
		for (const name of PARAMETERS) this.synth.target[name] = parameters[name][0];
		this.synth.process(output[0]);
		return true;
	}
}

registerProcessor("surface", SurfaceProcessor);
