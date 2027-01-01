import { describe, expect, it } from "vitest";
import { EngineBank, EngineEventClip, EngineLayer } from "../../src/audio/EngineLayerMixer";
import EngineSynth from "../../src/audio/EngineSynth";

const RATE = 48000;
const CYCLES = 8;
/** Harmônico do ciclo de duas voltas: o de explosão de um seis cilindros */
const FIRING = 6;

/** Sorteio determinístico */
function seeded(): () => number {
	let state = 1;
	return () => (state = (state * 16807) % 2147483647) / 2147483647;
}

/**
 * Banco sintético: cada camada é um seno na frequência de explosão com fase inicial própria (como gravações
 * diferentes) e ruído opcional; o evento é um seno da mesma amplitude.
 */
function createBank(noise = 0): { bank: EngineBank; samples: Float32Array } {
	const random = seeded();
	const layers: EngineLayer[] = [];
	const chunks: number[] = [0, 0];
	const defs: [number, EngineLayer["load"], number][] = [
		[1000, "idle", 0],
		[2000, "on", 0.5],
		[3000, "on", 0.02],
		[4000, "on", 0.6],
		[2000, "off", 0.3],
		[4000, "off", 0.9],
	];
	for (const [rpm, load, phase] of defs) {
		const length = Math.round((CYCLES * 120 * RATE) / rpm);
		const loop = Array.from(
			{ length },
			(_, i) => 0.5 * Math.sin(2 * Math.PI * ((i / length) * CYCLES * FIRING + phase)) + noise * (random() - 0.5),
		);
		const start = chunks.length + length;
		for (let copy = 0; copy < 3; copy++) for (const sample of loop) chunks.push(sample);
		layers.push({ rpm, load, loopStart: start / RATE, loopEnd: (start + length) / RATE });
	}
	const events: EngineEventClip[] = ["upshift", "start", "pops"].map((name) => {
		const start = chunks.length;
		for (let i = 0; i < RATE / 2; i++) chunks.push(0.5 * Math.sin((2 * Math.PI * 170 * i) / RATE));
		return { name, start: start / RATE, end: chunks.length / RATE, rpm: 3000 };
	});
	return { bank: { audio: "x", layers, events }, samples: Float32Array.from(chunks) };
}

function createSynth(noise = 0) {
	const { bank, samples } = createBank(noise);
	return new EngineSynth(samples, RATE, bank, seeded());
}

function render(synth: EngineSynth, seconds: number): Float32Array {
	const out = new Float32Array(Math.round(seconds * RATE));
	const exhaust = new Float32Array(out.length);
	for (let i = 0; i < out.length; i += 128) synth.process(out.subarray(i, i + 128), exhaust.subarray(i, i + 128));
	return out.map((x, i) => x + exhaust[i]);
}

function rms(samples: Float32Array): number {
	return Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length);
}

function maxStep(samples: Float32Array): number {
	let step = 0;
	for (let i = 1; i < samples.length; i++) step = Math.max(step, Math.abs(samples[i] - samples[i - 1]));
	return step;
}

describe("EngineSynth", () => {
	it("toca na frequência de explosão da rotação pedida, também entre camadas", () => {
		const synth = createSynth();
		synth.load = 1;
		for (const rpm of [2000, 2600, 3500]) {
			synth.rpm = rpm;
			render(synth, 0.3);
			const out = render(synth, 1);
			let crossings = 0;
			for (let i = 1; i < out.length; i++) if (out[i - 1] < 0 && out[i] >= 0) crossings++;
			expect(Math.abs(crossings - (rpm / 120) * FIRING)).toBeLessThanOrEqual(1);
		}
	});

	it("nível constante entre camadas e cargas: gravações fora de fase não se cancelam", () => {
		const synth = createSynth();
		for (const [rpm, load] of [
			[1400, 1],
			[2450, 1],
			[3460, 1],
			[2830, 0],
			[2400, 0.5],
		]) {
			synth.rpm = rpm;
			synth.load = load;
			render(synth, 0.6);
			expect(rms(render(synth, 0.5))).toBeCloseTo(0.5 * Math.SQRT1_2, 1.5);
		}
	});

	it("a gravação curta não se repete igual, e os saltos não estalam", () => {
		const synth = createSynth(0.6);
		synth.rpm = 3000;
		synth.load = 1;
		render(synth, 0.5);
		const out = render(synth, 3);
		const lag = Math.round((CYCLES * 120 * RATE) / 3000);
		let difference = 0;
		for (let i = lag; i < out.length; i++) difference = Math.max(difference, Math.abs(out[i] - out[i - lag]));
		expect(difference).toBeGreaterThan(0.2);

		const clean = createSynth();
		clean.rpm = 3000;
		clean.load = 1;
		render(clean, 0.5);
		const slope = (0.5 * 2 * Math.PI * 150) / RATE;
		expect(maxStep(render(clean, 3))).toBeLessThan(slope * 1.1);
	});

	it("rotação e carga em degraus não estalam", () => {
		const synth = createSynth();
		synth.rpm = 2000;
		render(synth, 0.2);
		const steepest = (0.5 * 2 * Math.PI * 200) / RATE;
		for (const [rpm, load] of [
			[4000, 1],
			[2000, 0],
			[3500, 1],
		]) {
			synth.rpm = rpm;
			synth.load = load;
			expect(maxStep(render(synth, 0.4))).toBeLessThan(steepest * 1.5);
		}
	});

	it("troca cala o motor contínuo e o devolve sem buraco nem salto de nível", () => {
		const synth = createSynth();
		synth.rpm = 3000;
		synth.load = 1;
		render(synth, 0.5);
		synth.play("upshift", 3000);
		const out = render(synth, 1);
		const window = Math.round(RATE * 0.03);
		for (let i = 0; i + window < out.length; i += window) {
			const level = rms(out.subarray(i, i + window));
			expect(level).toBeGreaterThan(0.17);
			expect(level).toBeLessThan(0.56);
		}
		// no meio do evento só ele soa: 170 Hz, não os 150 Hz do motor
		const middle = out.subarray(RATE * 0.1, RATE * 0.3);
		let crossings = 0;
		for (let i = 1; i < middle.length; i++) if (middle[i - 1] < 0 && middle[i] >= 0) crossings++;
		expect(Math.abs(crossings - 34)).toBeLessThanOrEqual(1);
	});

	it("os estalos saem só pelo escapamento; as trocas, pelo motor inteiro", () => {
		for (const [name, expected] of [
			["pops", true],
			["upshift", false],
		] as const) {
			const synth = createSynth();
			synth.rpm = 3000;
			synth.play(name, 3000);
			const engine = new Float32Array(RATE / 4);
			const exhaust = new Float32Array(RATE / 4);
			synth.process(engine, exhaust);
			expect(rms(exhaust) > 0.1).toBe(expected);
			expect(rms(engine)).toBeGreaterThan(0.1);
		}
	});

	it("a partida começa do silêncio e um evento interrompe o outro sem estalo", () => {
		const synth = createSynth();
		synth.rpm = 1000;
		synth.play("start", 0);
		expect(Math.abs(render(synth, 0.003)[0])).toBeLessThan(0.01);
		render(synth, 0.2);
		synth.play("upshift", 3000);
		expect(maxStep(render(synth, 0.5))).toBeLessThan(0.05);
	});
});
