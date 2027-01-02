import { describe, expect, it } from "vitest";
import { BIOMES, LandscapeId } from "../../../src/data/biomes/biomes";
import BiomeMap from "../../../src/world/biomes/BiomeMap";
import { Plant, PlantingGround, scatter } from "../../../src/world/biomes/scatter";

/** Terreno plano com uma estrada reta de 14 m ao longo de x */
const flat: PlantingGround = {
	height: (_x, _z, slope) => {
		slope.x = slope.z = 0;
		return 3;
	},
	sand: () => 0,
	roadClearance: (_x, z) => Math.abs(z) - 7,
};

function plant(landscape: LandscapeId, x: number, z: number, size: number, ground = flat, amount = 1): Plant[] {
	return scatter(7, new BiomeMap(7, landscape), "scatter", x, z, size, ground, amount);
}

const byPlace = (a: Plant, b: Plant) => a.x - b.x || a.z - b.z;

describe("plantas e pedras", () => {
	it("um quadrado dividido em quatro dá as mesmas plantas, sem falta nem repetição na borda", () => {
		const whole = plant("floresta", 1024, -256, 256).sort(byPlace);
		const parts = [
			[1152, -128],
			[1024, -256],
			[1152, -256],
			[1024, -128],
		].flatMap(([x, z]) => plant("floresta", x, z, 128));
		expect(parts.sort(byPlace)).toEqual(whole);
		expect(whole.length).toBeGreaterThan(300);
	});

	it("cada espécie respeita a distância da via e a inclinação", () => {
		for (const landscape of ["campo", "deserto", "floresta"] as const) {
			const rules = BIOMES[landscape].scatter;
			for (const { model, z } of plant(landscape, 0, -512, 1024)) {
				const clearance = Math.min(
					...rules.filter((rule) => rule.model === model).map((rule) => rule.clearance),
				);
				expect(flat.roadClearance(0, z)).toBeGreaterThanOrEqual(clearance);
			}
			const cliff: PlantingGround = { ...flat, height: (_x, _z, slope) => (slope.x = 2) };
			expect(plant(landscape, 0, 0, 512, cliff)).toHaveLength(0);
		}
	});

	it("com menos plantas, ficam as mesmas", () => {
		const all = new Set(plant("floresta", 0, 0, 512).map(({ x, z }) => `${x} ${z}`));
		const some = plant("floresta", 0, 0, 512, flat, 0.4);
		expect(some.length).toBeLessThan(0.55 * all.size);
		expect(some.length).toBeGreaterThan(0.25 * all.size);
		for (const { x, z } of some) expect(all.has(`${x} ${z}`)).toBe(true);
	});
});
