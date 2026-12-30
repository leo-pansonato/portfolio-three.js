import { describe, expect, it } from "vitest";
import TireHeat, { VAPOR_TEMPERATURE } from "../../src/vehicle/TireHeat";

const DT = 1 / 60; // s
const FRICTION = 4000; // N

/** Desliza por `seconds` e devolve quando a fumaça começou (s) e o calor total em vapor (J) */
function slide(heat: TireHeat, treadSpeed: number, groundSpeed: number, seconds: number, slip: number, dt = DT) {
	let onset = Infinity;
	let vapor = 0;
	for (let i = 0; i < Math.round(seconds / dt); i++) {
		heat.step(FRICTION * slip, treadSpeed, groundSpeed, dt);
		if (heat.vaporPower > 500 && onset === Infinity) onset = i * dt;
		vapor += heat.vaporPower * dt;
	}
	return { onset, vapor };
}

describe("TireHeat", () => {
	it("rolando sem deslizar não esquenta nem fumega", () => {
		const heat = new TireHeat(0.33, 0.26);
		expect(slide(heat, 30, 30, 20, 0).vapor).toBe(0);
		expect(heat.surface).toBeLessThan(60);
	});

	it("derrapada curta só marca o piso; queimar parado fumega depois de um a três segundos", () => {
		expect(slide(new TireHeat(0.33, 0.26), 20, 15, 0.5, 8).vapor).toBe(0);
		const burnout = slide(new TireHeat(0.33, 0.26), 15, 0, 5, 15);
		expect(burnout.onset).toBeGreaterThan(1);
		expect(burnout.onset).toBeLessThan(3);
		expect(burnout.vapor).toBeGreaterThan(0);
	});

	it("roda travada concentra o calor no contato: fumega antes, mas o piso novo leva a maior parte", () => {
		const locked = slide(new TireHeat(0.33, 0.26), 0, 20, 3, 20);
		const burnout = slide(new TireHeat(0.33, 0.26), 20, 0, 3, 20);
		expect(locked.onset).toBeLessThan(burnout.onset);
		expect(locked.vapor).toBeLessThan(burnout.vapor);
	});

	it("depois de uma queima volta a fumegar mais cedo, e o calor passa", () => {
		const heat = new TireHeat(0.33, 0.26);
		const first = slide(heat, 15, 0, 6, 15).onset;
		slide(heat, 20, 20, 4, 0);
		expect(heat.surface).toBeLessThan(VAPOR_TEMPERATURE);
		expect(heat.vaporPower).toBe(0);
		expect(slide(heat, 15, 0, 6, 15).onset).toBeLessThan(first);
	});

	it("não depende do passo de física", () => {
		const coarse = slide(new TireHeat(0.33, 0.26), 15, 0, 5, 15, 1 / 60);
		const fine = slide(new TireHeat(0.33, 0.26), 15, 0, 5, 15, 1 / 240);
		expect(coarse.vapor / fine.vapor).toBeCloseTo(1, 1);
	});
});
