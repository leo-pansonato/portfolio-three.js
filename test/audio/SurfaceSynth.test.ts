import { describe, expect, it } from "vitest";
import SurfaceSynth from "../../src/audio/SurfaceSynth";
import { VehicleSoundParams } from "../../src/audio/vehicleSound";

const RATE = 48000;

function render(synth: SurfaceSynth, seconds: number): Float32Array {
	const out = new Float32Array(Math.round(seconds * RATE));
	for (let i = 0; i < out.length; i += 128) synth.process(out.subarray(i, i + 128));
	return out;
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

	it("batida mais forte soa mais, decai e termina em silêncio", () => {
		const hit = (intensity: number) => {
			const synth = new SurfaceSynth(RATE);
			synth.hit(intensity);
			return render(synth, 2);
		};
		const weak = hit(0.3);
		const strong = hit(1);
		expect(peak(strong)).toBeGreaterThan(2 * peak(weak));
		expect(Math.abs(strong[0])).toBeLessThan(0.1);
		expect(rms(strong.subarray(RATE * 0.8))).toBeLessThan(0.02 * rms(strong.subarray(0, RATE * 0.1)));
		expect(peak(strong.subarray(RATE * 1.5))).toBe(0);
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
		});
		for (let i = 0; i < 5; i++) {
			synth.hit(1);
			const out = render(synth, 0.2);
			expect(out.every(Number.isFinite)).toBe(true);
			expect(peak(out)).toBeLessThanOrEqual(1);
		}
	});
});
