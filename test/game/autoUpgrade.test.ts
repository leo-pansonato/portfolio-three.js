import { describe, expect, it } from "vitest";
import { PART_KINDS, VehicleParts } from "../../src/data/vehicles/parts";
import { upgradeTo } from "../../src/game/garage/autoUpgrade";
import type { VehicleFigures } from "../../src/game/garage/figures";
import { rate } from "../../src/game/garage/ratings";

const levels = (parts: VehicleParts) => PART_KINDS.reduce((sum, kind) => sum + parts[kind], 0);

describe("melhoria automática", () => {
	it("fica com a montagem mais forte que ainda cabe na classe, em poucas medições", async () => {
		let measured = 0;
		const indexOf = (parts: VehicleParts) => {
			measured++;
			return Promise.resolve(450 + 10 * levels(parts));
		};
		const parts = await upgradeTo("A", indexOf);
		expect(450 + 10 * levels(parts)).toBe(700);
		// nenhuma peça dois níveis à frente de outra
		const all = PART_KINDS.map((kind) => parts[kind]);
		expect(Math.max(...all) - Math.min(...all)).toBeLessThanOrEqual(1);
		expect(measured).toBeLessThanOrEqual(6);
	});

	it("num carro que não chega à classe, põe tudo; num que já passou dela, não põe nada", async () => {
		expect(levels(await upgradeTo("R", () => Promise.resolve(500)))).toBe(3 * PART_KINDS.length);
		expect(levels(await upgradeTo("D", () => Promise.resolve(500)))).toBe(0);
	});
});

describe("notas do carro", () => {
	const figures: VehicleFigures = {
		power: 300_000,
		torque: 500,
		mass: 1500,
		frontWeight: 0.5,
		topSpeed: 75,
		looseTraction: 0.4,
		launch: 4,
		overtake: 5,
		braking: 35,
		cornering: 1,
		roll: 2,
		brakeHeat: 500,
		lap: 56,
	};

	it("ficam entre 0 e 10 e sobem com o número que melhora", () => {
		const base = rate(figures);
		for (const value of Object.values(base)) expect(value > 0 && value < 10).toBe(true);
		const better = rate({
			...figures,
			topSpeed: 80,
			looseTraction: 0.5,
			launch: 3,
			overtake: 4,
			braking: 30,
			cornering: 1.2,
		});
		for (const name of Object.keys(base) as (keyof typeof base)[]) expect(better[name]).toBeGreaterThan(base[name]);
		expect(rate({ ...figures, launch: 0.5, braking: 200 })).toMatchObject({ launch: 10, braking: 0 });
	});
});
