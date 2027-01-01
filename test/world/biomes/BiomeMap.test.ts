import { describe, expect, it } from "vitest";
import { BIOME_IDS } from "../../../src/data/biomes/biomes";
import BiomeMap, { createBiomeBlend, TRANSITION } from "../../../src/world/biomes/BiomeMap";

const SEEDS = [1, 7, 20261231];

describe("paisagens ao longo da viagem", () => {
	it.each(SEEDS)("semente %s: em 100 km passa por todas, sem salto e sem repetir a vizinha", (seed) => {
		const map = new BiomeMap(seed, "jornada");
		const blend = createBiomeBlend();
		const seen = new Set<string>();
		let weight = 0;
		let here = map.at(0, blend).from;
		for (let x = 0; x <= 100000; x += 50) {
			map.at(x, blend);
			seen.add(blend.from);
			if (blend.from !== here) {
				// só troca de nome quando a transição já acabou
				expect(weight).toBeGreaterThan(0.97);
				here = blend.from;
				weight = 0;
			}
			expect(blend.t).toBeGreaterThanOrEqual(weight);
			expect(blend.t - weight).toBeLessThan(0.03);
			expect(blend.from === blend.to).toBe(blend.t === 0);
			weight = blend.t;
		}
		expect([...seen].sort()).toEqual([...BIOME_IDS].sort());
	});

	it("o começo é de uma paisagem só, e ir direto ao longe dá o mesmo que chegar andando", () => {
		for (const seed of SEEDS) {
			expect(new BiomeMap(seed, "jornada").at(0, createBiomeBlend()).t).toBe(0);
			const walked = new BiomeMap(seed, "jornada");
			for (let x = 0; x < 60000; x += 500) walked.at(x, createBiomeBlend());
			const jumped = new BiomeMap(seed, "jornada");
			for (const x of [57300, 12000, 31000]) {
				expect(jumped.at(x, createBiomeBlend())).toEqual(walked.at(x, createBiomeBlend()));
			}
		}
	});

	it("a transição mais próxima contém o ponto ou está à frente ou atrás dele", () => {
		const map = new BiomeMap(7, "jornada");
		for (let x = 0; x < 50000; x += 333) {
			const blend = map.at(x, createBiomeBlend());
			const { from, to, middle } = map.nearest(x);
			if (blend.t > 0) expect({ from, to }).toEqual({ from: blend.from, to: blend.to });
			else expect(Math.abs(x - middle)).toBeGreaterThanOrEqual(TRANSITION / 2 - 1e-6);
		}
	});

	it("uma paisagem fixa não muda nunca", () => {
		const map = new BiomeMap(7, "deserto");
		expect(map.at(80000, createBiomeBlend())).toEqual({ from: "deserto", to: "deserto", t: 0 });
		expect(map.nearest(80000).middle).toBe(Infinity);
	});
});
