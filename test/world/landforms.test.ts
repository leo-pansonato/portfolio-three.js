import { describe, expect, it } from "vitest";
import { COUNTRY_ROAD, HIGHWAY } from "../../src/data/world/roads";
import { LandscapeId } from "../../src/data/biomes/biomes";
import BiomeMap from "../../src/world/biomes/BiomeMap";
import { Hill } from "../../src/world/road/Hills";
import { SLOT_ROWS } from "../../src/world/road/landforms";
import RoadPath from "../../src/world/road/RoadPath";
import Structures from "../../src/world/structures/Structures";
import Dunes from "../../src/world/terrain/Dunes";
import Mountains from "../../src/world/terrain/Mountains";
import Relief from "../../src/world/terrain/Relief";

const SLOTS = 20;

function create(seed: number, landscape: LandscapeId, shape = COUNTRY_ROAD) {
	const biomes = new BiomeMap(seed, landscape);
	const relief = new Relief(seed, biomes);
	const path = new RoadPath(seed, relief, shape);
	path.extendRows(SLOTS * SLOT_ROWS);
	const hills = Array.from({ length: SLOTS }, (_, i) => path.hills.slot(i));
	return { biomes, relief, path, hills, structures: new Structures(seed, path, relief, shape.halfWidth) };
}

describe("ladeiras e dunas no caminho", () => {
	it.each([
		{ name: "estrada", shape: COUNTRY_ROAD },
		{ name: "rodovia", shape: HIGHWAY },
	])("$name: aparecem de vez em quando, longe da largada, das pontes e dos túneis", ({ shape }) => {
		let found = 0;
		for (const seed of [1, 2, 3]) {
			const { hills, structures } = create(seed, "campo", shape);
			expect(hills[0]).toBeNull();
			hills.forEach((hill, i) => {
				if (!hill) return;
				found++;
				expect(hill.dune).toBe(false);
				expect(Math.abs(hill.height)).toBeGreaterThanOrEqual(6);
				expect(Math.abs(hill.height)).toBeLessThan(40);
				for (const kind of ["bridge", "tunnel"] as const) {
					const { from } = structures.next(kind, i * SLOT_ROWS);
					expect(from).toBeGreaterThan(hill.to);
				}
			});
		}
		expect(found / (3 * (SLOTS - 1))).toBeGreaterThan(0.25);
		expect(found / (3 * (SLOTS - 1))).toBeLessThan(0.8);
	});

	it("o chão em volta sobe e desce junto com a via", () => {
		const { relief, path, hills, structures } = create(1, "campo");
		let checked = 0;
		for (const hill of hills) {
			if (!hill) continue;
			checked++;
			for (let row = hill.from; row <= hill.to; row += 10) {
				const [x, z] = path.axis.subarray(4 * row, 4 * row + 2);
				const raised = structures.height(x, z, structures.near(x, x)) - relief.height(x, z);
				expect(Math.abs(raised - path.hills.height(row))).toBeLessThan(6);
			}
			const [x, z, rightX, rightZ] = path.axis.subarray(4 * hill.crest, 4 * hill.crest + 4);
			const aside = structures.near(x, x);
			expect(structures.height(x + 100 * rightX, z + 100 * rightZ, aside)).toBeCloseTo(
				relief.height(x + 100 * rightX, z + 100 * rightZ) + hill.height,
				1,
			);
		}
		expect(checked).toBeGreaterThan(5);
	});

	it.each([
		{ name: "estrada", shape: COUNTRY_ROAD, kmh: 250 },
		{ name: "rodovia", shape: HIGHWAY, kmh: 280 },
	])("$name: a $kmh km/h, a crista mais fechada não tira todo o peso do carro", ({ shape, kmh }) => {
		const speed = kmh / 3.6;
		expect((speed * speed) / shape.steep.minVerticalRadius).toBeLessThan(0.9 * 9.81);
	});

	it("no deserto, toda ladeira é uma duna que sobe", () => {
		const hills = create(1, "deserto").hills.filter((hill): hill is Hill => hill !== null);
		expect(hills.length).toBeGreaterThan(5);
		for (const hill of hills) {
			expect(hill.dune).toBe(true);
			expect(hill.height).toBeGreaterThan(0);
			expect(hill.crest - hill.from).toBeGreaterThan(hill.to - hill.crest);
		}
	});
});

describe("dunas", () => {
	it("existem só no deserto, sem degraus nem encosta mais íngreme que a areia aguenta", () => {
		expect(new Dunes(1, new BiomeMap(1, "campo")).height(3000, 500)).toBe(0);
		const dunes = new Dunes(1, new BiomeMap(1, "deserto"));
		let tallest = 0;
		let steepest = 0;
		let bare = 0;
		const count = 20000;
		for (let i = 0; i < count; i++) {
			const x = (i * 7.31) % 9000;
			const z = ((i * 13.7) % 2000) - 1000;
			const height = dunes.height(x, z);
			tallest = Math.max(tallest, height);
			if (height < 0.5) bare++;
			steepest = Math.max(steepest, Math.hypot(dunes.height(x + 1, z) - height, dunes.height(x, z + 1) - height));
		}
		expect(tallest).toBeGreaterThan(12);
		expect(tallest).toBeLessThanOrEqual(21);
		expect(steepest).toBeLessThan(Math.tan((36 * Math.PI) / 180));
		expect(bare / count).toBeGreaterThan(0.25);
		expect(bare / count).toBeLessThan(0.75);
	});
});

describe("serras", () => {
	it("deixam a via livre e sobem ao longe, iguais para a mesma semente", () => {
		const { biomes, path } = create(1, "campo");
		const mountains = new Mountains(1, path, biomes);
		const again = new Mountains(1, create(1, "campo").path, biomes);
		let tallest = 0;
		for (let row = 200; row < 8000; row += 200) {
			const [x, z] = path.axis.subarray(4 * row, 4 * row + 2);
			for (const side of [-1, 1]) {
				expect(mountains.height(x, z + side * 800)).toBe(0);
				const far = mountains.height(x, z + side * 3500);
				expect(far).toBe(again.height(x, z + side * 3500));
				tallest = Math.max(tallest, far);
			}
		}
		expect(tallest).toBeGreaterThan(300);
	});
});
