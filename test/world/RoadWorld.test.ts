import { describe, expect, it } from "vitest";
import { CELL_SIZE } from "../../src/core/coordinates";
import { COUNTRY_ROAD, HIGHWAY } from "../../src/data/world/roads";
import { SLOT_ROWS } from "../../src/world/road/landforms";
import RoadPath, { MAX_HEADING, PATH_START_X, ROW_STEP } from "../../src/world/road/RoadPath";
import RoadWorld, { TerrainChunk, WorldChunk } from "../../src/world/RoadWorld";
import { createSurfaceSample } from "../../src/world/SurfaceProbe";
import Relief from "../../src/world/terrain/Relief";

const SEEDS = [1, 7, 20261231];

function createPath(seed: number, shape = COUNTRY_ROAD): RoadPath {
	return new RoadPath(seed, new Relief(seed), shape);
}

/** Mundo com registro do que está vivo */
function createWorld(seed: number) {
	const alive = new Set<WorldChunk>();
	const world = new RoadWorld(seed, {
		add: (chunk) => alive.add(chunk),
		remove: (chunk) => expect(alive.delete(chunk)).toBe(true),
	});
	const fill = (x: number, z: number) => {
		world.follow(x, z);
		while (world.build());
	};
	return { world, alive, fill };
}

/** Ponto do eixo numa linha da via */
function at(path: RoadPath, row: number): [x: number, z: number] {
	return [path.axis[4 * row], path.axis[4 * row + 1]];
}

describe("traçado da estrada sem fim", () => {
	it.each(
		SEEDS.flatMap((seed) => [
			{ seed, name: "estrada", shape: COUNTRY_ROAD },
			{ seed, name: "rodovia", shape: HIGHWAY },
		]),
	)("$name $seed: 20 km dentro dos limites de curva, rumo, rampa e crista", ({ seed, shape }) => {
		const path = createPath(seed, shape);
		const rows = 20000 / ROW_STEP;
		path.extendRows(rows);
		let tightest = 0;
		/** Maior rampa e maior curvatura fora e dentro das ladeiras */
		const steepest = [0, 0];
		const sharpest = [0, 0];
		let curved = 0;
		for (let row = 1; row < rows - 1; row++) {
			const [before, here, after] = [row - 1, row, row + 1].map((r) => path.axis.subarray(4 * r, 4 * r + 4));
			expect(here[0]).toBeGreaterThan(before[0]);
			expect(Math.hypot(here[0] - before[0], here[1] - before[1])).toBeCloseTo(ROW_STEP, 9);
			const turn = Math.abs(Math.atan2(-after[2], after[3]) - Math.atan2(-here[2], here[3])) / ROW_STEP;
			tightest = Math.max(tightest, turn);
			if (turn > 1e-6) curved++;
			expect(Math.abs(Math.atan2(-here[2], here[3]))).toBeLessThanOrEqual(MAX_HEADING + 0.01);
			const [low, middle, high] = [row - 1, row, row + 1].map((r) => path.height(r));
			const hill = path.hills.slot(Math.floor(row / SLOT_ROWS));
			const on = hill && row >= hill.from - 1 && row <= hill.to + 1 ? 1 : 0;
			steepest[on] = Math.max(steepest[on], Math.abs(high - middle) / ROW_STEP);
			sharpest[on] = Math.max(sharpest[on], Math.abs(high - 2 * middle + low) / ROW_STEP ** 2);
		}
		expect(tightest).toBeLessThanOrEqual(1.001 / shape.minRadius);
		expect(steepest[0]).toBeLessThanOrEqual(shape.maxGrade + 1e-9);
		expect(sharpest[0]).toBeLessThanOrEqual(1.001 / shape.minVerticalRadius);
		// as ladeiras são conferidas a cada 8 m: no meio, passam um fio de cabelo
		expect(steepest[1]).toBeGreaterThan(shape.maxGrade);
		expect(steepest[1]).toBeLessThanOrEqual(1.02 * shape.steep.maxGrade);
		expect(sharpest[1]).toBeLessThanOrEqual(1.05 / shape.steep.minVerticalRadius);
		// nem só reta, nem só curva
		expect(curved / rows).toBeGreaterThan(0.35);
		expect(curved / rows).toBeLessThan(0.95);
	});

	it("depende só da semente, não de como é pedida", () => {
		const whole = createPath(7);
		const pieces = createPath(7);
		whole.extendRows(6000);
		for (let row = 100; row <= 6000; row += 100) {
			pieces.extendTo(PATH_START_X + row);
			pieces.extendRows(row);
		}
		expect(pieces.axis.slice(0, 24000)).toEqual(whole.axis.slice(0, 24000));
		for (let row = 0; row < 6000; row += 7) expect(pieces.height(row)).toBe(whole.height(row));
		const other = createPath(8);
		other.extendRows(6000);
		expect(at(other, 5999)).not.toEqual(at(whole, 5999));
	});

	it("passa pela largada, reta e plana", () => {
		for (const seed of SEEDS) {
			const path = createPath(seed);
			path.extendRows(400);
			const row = path.rowAt(0);
			expect(at(path, row)[1]).toBeCloseTo(COUNTRY_ROAD.startZ, 6);
			expect(Math.abs(path.height(row))).toBeLessThan(0.5);
		}
	});
});

describe("mundo da estrada sem fim", () => {
	it("a mesma semente dá o mesmo mundo, indo ou voltando", () => {
		const forward = createWorld(7);
		const backward = createWorld(7);
		const places = [0, 500, 1000, 1500];
		const path = createPath(7);
		path.extendTo(2000);
		const go = ({ fill }: ReturnType<typeof createWorld>, x: number) => fill(...at(path, path.rowAt(x)));
		for (const x of places) go(forward, x);
		for (const x of [...places].reverse()) go(backward, x);
		go(backward, 1500);

		const key = (chunk: WorldChunk) =>
			chunk.kind === "road" ? `road ${chunk.strip.start}` : `${chunk.kind} ${chunk.grid.x} ${chunk.grid.z}`;
		const heights = (chunk: WorldChunk) => (chunk.kind === "road" ? chunk.strip.heights : chunk.grid.heights);
		const others = new Map([...backward.alive].map((chunk) => [key(chunk), heights(chunk)]));
		let compared = 0;
		for (const chunk of forward.alive) {
			const other = others.get(key(chunk));
			if (!other) continue;
			compared++;
			expect(heights(chunk)).toEqual(other);
		}
		expect(compared).toBeGreaterThan(60);
	});

	it("não há fresta entre trechos da via nem entre quadrados do terreno", () => {
		const { alive, fill } = createWorld(1);
		const path = createPath(1);
		path.extendTo(4000);
		fill(...at(path, path.rowAt(3000)));

		const strips = [...alive].flatMap((chunk) => (chunk.kind === "road" ? [chunk.strip] : []));
		strips.sort((a, b) => a.start - b.start);
		expect(strips.length).toBeGreaterThan(5);
		for (let i = 1; i < strips.length; i++) {
			const [before, after] = [strips[i - 1], strips[i]];
			const last = (before.firstSpan + before.spans) * before.columns;
			const first = after.firstSpan * after.columns;
			expect(after.heights.slice(first, first + after.columns)).toEqual(
				before.heights.slice(last, last + before.columns),
			);
		}

		const terrain = [...alive].filter((chunk): chunk is TerrainChunk => chunk.kind !== "road");
		const cells = new Map(
			terrain.filter(({ kind }) => kind === "cell").map((cell) => [`${cell.grid.x} ${cell.grid.z}`, cell]),
		);
		const slope = { x: 0, z: 0 };
		let edges = 0;
		for (const { grid } of cells.values()) {
			for (const [dx, dz] of [
				[1, 0],
				[0, 1],
				[-1, 0],
				[0, -1],
			]) {
				const x = grid.x + dx * CELL_SIZE;
				const z = grid.z + dz * CELL_SIZE;
				const neighbor =
					cells.get(`${x} ${z}`)?.grid ??
					terrain.find(
						({ kind, grid: tile }) =>
							kind === "tile" &&
							x >= tile.x &&
							x < tile.x + tile.quads * tile.step &&
							z >= tile.z &&
							z < tile.z + tile.quads * tile.step,
					)?.grid;
				if (!neighbor) continue;
				edges++;
				const edgeX = dx > 0 ? x : grid.x;
				const edgeZ = dz > 0 ? z : grid.z;
				for (let along = 0; along <= CELL_SIZE; along += 1) {
					const px = dx === 0 ? grid.x + along : edgeX;
					const pz = dz === 0 ? grid.z + along : edgeZ;
					expect(Math.abs(neighbor.height(px, pz, slope) - grid.height(px, pz, slope))).toBeLessThan(1e-4);
				}
			}
		}
		expect(edges).toBeGreaterThan(60);
	});

	it("a pista fica por cima do terreno e o acostamento desce nele sem degrau", () => {
		const { world, fill } = createWorld(20261231);
		const path = createPath(20261231);
		const out = createSurfaceSample();
		path.extendTo(6000);
		path.extendRows(path.rows);
		for (const center of [1200, 2600, 4000, 5400]) {
			const middle = path.rowAt(center);
			fill(...at(path, middle));
			for (let row = middle - 150; row < middle + 150; row += 5) {
				// pontes e túneis têm testes próprios
				if ([-8, 0, 8].some((rows) => world.structures.at(row + rows))) continue;
				const [x, z, rightX, rightZ] = path.axis.subarray(4 * row, 4 * row + 4);
				let previous = NaN;
				for (let offset = -14; offset <= 14; offset += 0.25) {
					expect(world.sample(x + offset * rightX, z + offset * rightZ, 1000, out)).toBe(true);
					if (Math.abs(offset) <= 5) {
						expect(Math.abs(out.height - (path.height(row) - path.bank(row) * offset))).toBeLessThan(0.06);
						// asfalto, não grama
						expect(out.grip).toBeGreaterThan(0.9);
					}
					expect(Math.abs(out.height - previous) > 0.35).toBe(false);
					previous = out.height;
					// a borda do acostamento é asfalto em todo o comprimento: o barranco não avança sobre ela
					if (Math.abs(offset) === 7.25) expect(out.looseness).toBe(0);
				}
			}
		}
	});

	it("anda 6 km sem acumular pedaços e solta tudo no fim", () => {
		const { world, alive, fill } = createWorld(7);
		const path = createPath(7);
		path.extendTo(6000);
		let most = 0;
		for (let x = 0; x <= 6000; x += 200) {
			fill(...at(path, path.rowAt(x)));
			expect(world.pending).toBe(0);
			most = Math.max(most, alive.size);
		}
		expect(most).toBeLessThan(150);
		world.clear();
		expect(alive.size).toBe(0);
	});

	it("o que está perto do carro existe assim que ele chega, sem esperar a fila", () => {
		const { world } = createWorld(7);
		const out = createSurfaceSample();
		world.follow(0, 0);
		expect(world.pending).toBeGreaterThan(0);
		for (const [x, z] of [
			[0, 0],
			[150, 0],
			[-150, 60],
			[0, 150],
		])
			expect(world.sample(x, z, 1000, out)).toBe(true);
	});

	it("deslocar a origem não muda o piso", () => {
		const { world, fill } = createWorld(7);
		const [before, after] = [createSurfaceSample(), createSurfaceSample()];
		fill(600, 0);
		world.sample(601.25, 3.5, 1000, before);
		world.origin.x = 512;
		world.origin.z = -512;
		world.sample(601.25 - 512, 3.5 + 512, 1000, after);
		expect(after).toEqual(before);
	});
});
