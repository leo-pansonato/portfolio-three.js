import { describe, expect, it } from "vitest";
import * as math from "../../src/core/math";

/** Maior erro em unidades da última casa (ulp) contra o `Math` do motor, que erra até ~1 */
function worstError(own: (x: number) => number, native: (x: number) => number, from: number, to: number): number {
	const SAMPLES = 200_000;
	let worst = 0;
	for (let i = 0; i <= SAMPLES; i++) {
		const x = from + ((to - from) * i) / SAMPLES;
		const expected = native(x);
		// perto de zero a última casa encolhe sem limite; 2⁻⁶⁰ já está muito abaixo do que a física distingue
		const ulp = Math.max(2 ** (Math.floor(Math.log2(Math.abs(expected))) - 52), 2 ** -60);
		worst = Math.max(worst, Math.abs(own(x) - expected) / ulp);
	}
	return worst;
}

describe("matemática reproduzível", () => {
	it.each([
		["sin", math.sin, Math.sin, -20, 20],
		["sin, muitas voltas", math.sin, Math.sin, -5e5, 5e5],
		["cos", math.cos, Math.cos, -20, 20],
		["atan", math.atan, Math.atan, -30, 30],
		["exp", math.exp, Math.exp, -40, 40],
		["log", math.log, Math.log, 1e-6, 50],
	])("%s erra até 2 ulp", (_name, own, native, from, to) => {
		expect(worstError(own, native, from, to)).toBeLessThanOrEqual(2);
	});

	it("tan erra até 4 ulp e pow, na faixa dos pneus, até 4", () => {
		expect(worstError(math.tan, Math.tan, -1.5, 1.5)).toBeLessThanOrEqual(4);
		const power = (x: number) => math.pow(x, 0.85);
		expect(worstError(power, (x) => Math.pow(x, 0.85), 0.05, 6)).toBeLessThanOrEqual(4);
	});

	it("atan2 cobre os quatro quadrantes e os eixos", () => {
		for (const [y, x] of [
			[1, 2],
			[1, -2],
			[-1, -2],
			[-1, 2],
			[1, 0],
			[-1, 0],
			[0, -1],
			[0, 1],
			[0, 0],
		]) {
			expect(math.atan2(y, x)).toBeCloseTo(Math.atan2(y, x), 15);
		}
	});

	it("trata os extremos", () => {
		expect(math.sin(0)).toBe(0);
		expect(math.cos(0)).toBe(1);
		expect(math.exp(0)).toBe(1);
		expect(math.exp(-1000)).toBe(0);
		expect(math.exp(1000)).toBe(Infinity);
		expect(math.log(1)).toBe(0);
		expect(math.log(0)).toBe(-Infinity);
		expect(math.log(-1)).toBeNaN();
		expect(math.atan(1e300)).toBe(Math.PI / 2);
		expect(math.pow(0, 0.8)).toBe(0);
		expect(math.sin(NaN)).toBeNaN();
		expect(math.hypot(3, 4)).toBe(5);
		expect(math.hypot(2, 3, 6)).toBe(7);
	});
});
