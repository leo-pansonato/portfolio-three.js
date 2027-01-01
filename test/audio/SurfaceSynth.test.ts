import { describe, expect, it } from "vitest";
import SurfaceSynth from "../../src/audio/SurfaceSynth";
import { VehicleSoundParams } from "../../src/audio/vehicleSound";

const RATE = 48000;

/** As três saídas: pneus dianteiros, traseiros e ar */
function renderParts(synth: SurfaceSynth, seconds: number): Float32Array[] {
	const parts = [0, 1, 2].map(() => new Float32Array(Math.round(seconds * RATE)));
	const [front, rear, air] = parts;
	for (let i = 0; i < air.length; i += 128) {
		synth.process(front.subarray(i, i + 128), rear.subarray(i, i + 128), air.subarray(i, i + 128));
	}
	return parts;
}

function render(synth: SurfaceSynth, seconds: number): Float32Array {
	const [front, rear, air] = renderParts(synth, seconds);
	return air.map((x, i) => x + front[i] + rear[i]);
}

function level(params: Partial<VehicleSoundParams>): number {
	const synth = new SurfaceSynth(RATE);
	Object.assign(synth.target, params);
	render(synth, 0.3);
	return rms(render(synth, 1));
}

function rms(samples: Float32Array): number {
	return Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length);
}

/** Fração da energia acima de `cutoff` (Hz): passa-alta de primeira ordem aplicado duas vezes */
function trebleShare(samples: Float32Array, cutoff: number): number {
	const keep = Math.exp((-2 * Math.PI * cutoff) / RATE);
	let low1 = 0;
	let low2 = 0;
	const treble = samples.map((x) => {
		low1 += (x - low1) * (1 - keep);
		low2 += (x - low1 - low2) * (1 - keep);
		return x - low1 - low2;
	});
	return (rms(treble) / rms(samples)) ** 2;
}

const peak = (samples: Float32Array) => samples.reduce((max, x) => Math.max(max, Math.abs(x)), 0);

describe("SurfaceSynth", () => {
	it("parado é silêncio; vento e rolamento crescem com a velocidade, e no ar só resta o vento", () => {
		expect(level({ rolling: 1 })).toBe(0);
		const slow = level({ speed: 15, rolling: 1 });
		const fast = level({ speed: 45, rolling: 1 });
		expect(slow).toBeGreaterThan(0);
		expect(fast).toBeGreaterThan(3 * slow);
		expect(level({ speed: 45, rolling: 0 })).toBeLessThan(fast);
	});

	it("pneu soa mais quanto mais desliza e quanto mais carga leva", () => {
		const light = level({ rearSlide: 2, rearLoad: 1 });
		const strong = level({ rearSlide: 8, rearLoad: 1 });
		expect(strong).toBeGreaterThan(2 * light);
		expect(level({ rearSlide: 8, rearLoad: 0.3 })).toBeLessThan(strong);
	});

	it("rodas travadas em reta soam como borracha arrastando, sem chiado agudo em alta velocidade", () => {
		for (const speed of [10, 20, 40]) {
			const synth = new SurfaceSynth(RATE);
			Object.assign(synth.target, { rearSlide: speed, rearLoad: 0.75, speed, rolling: 1 });
			render(synth, 0.3);
			expect(trebleShare(render(synth, 1), 3000)).toBeLessThan(0.05);
		}
	});

	it("na areia o pneu não canta, e o rolamento soa mais que no asfalto sem virar chiado", () => {
		const sound = (params: Partial<VehicleSoundParams>) => {
			const synth = new SurfaceSynth(RATE);
			Object.assign(synth.target, params);
			render(synth, 0.3);
			return render(synth, 1);
		};
		const rolling = { speed: 17, rolling: 1 };
		const sand = { looseness: 1, roughness: 0.6, frontLooseness: 1, rearLooseness: 1 };
		const [road, loose] = [sound(rolling), sound({ ...rolling, ...sand })];
		expect(rms(loose)).toBeGreaterThan(1.5 * rms(road));
		expect(rms(loose)).toBeLessThan(5 * rms(road));
		expect(trebleShare(loose, 3000)).toBeLessThan(0.1);
		const slide = { ...rolling, rearSlide: 8, rearLoad: 1 };
		expect(rms(sound({ ...slide, ...sand }))).toBeLessThan(rms(sound(slide)));
	});

	it("cada eixo canta na própria saída, e o vento só no ar", () => {
		const synth = new SurfaceSynth(RATE);
		Object.assign(synth.target, { rearSlide: 8, rearLoad: 1 });
		render(synth, 0.3);
		const [front, rear, air] = renderParts(synth, 0.5).map(rms);
		expect(rear).toBeGreaterThan(0.01);
		expect(front).toBe(0);
		expect(air).toBe(0);
	});

	it("tudo ao mesmo tempo não satura nem gera valor inválido", () => {
		const synth = new SurfaceSynth(RATE);
		Object.assign(synth.target, {
			frontSlide: 60,
			rearSlide: 60,
			frontLoad: 3,
			rearLoad: 3,
			speed: 90,
			rolling: 1,
			roughness: 1,
			looseness: 0.5,
		});
		for (let i = 0; i < 5; i++) {
			const parts = renderParts(synth, 0.2);
			expect(parts.every((part) => part.every(Number.isFinite))).toBe(true);
			for (const part of parts) expect(peak(part)).toBeLessThanOrEqual(1);
		}
	});
});
