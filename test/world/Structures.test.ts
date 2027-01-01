import { describe, expect, it } from "vitest";
import { LandscapeId } from "../../src/data/biomes/biomes";
import { COUNTRY_ROAD, HIGHWAY } from "../../src/data/world/roads";
import { ROW_STEP } from "../../src/world/road/RoadPath";
import RoadWorld, { WorldChunk } from "../../src/world/RoadWorld";
import { buildStructures } from "../../src/world/structures/structureMesh";
import { SPAN_ROWS, StructureKind } from "../../src/world/structures/Structures";
import { createSurfaceSample } from "../../src/world/SurfaceProbe";

const PLACES = [
	{ name: "estrada", seed: 7, landscape: "campo" as LandscapeId, shape: COUNTRY_ROAD },
	{ name: "estrada", seed: 20261231, landscape: "floresta" as LandscapeId, shape: COUNTRY_ROAD },
	{ name: "rodovia", seed: 3, landscape: "deserto" as LandscapeId, shape: HIGHWAY },
];

function createWorld({ seed, landscape, shape }: (typeof PLACES)[number]) {
	const alive = new Set<WorldChunk>();
	const sink = { add: (chunk: WorldChunk) => alive.add(chunk), remove: (chunk: WorldChunk) => alive.delete(chunk) };
	const world = new RoadWorld(seed, sink as never, shape, landscape);
	/** Ponto a `offset` m do eixo numa linha */
	const at = (row: number, offset = 0): [number, number] => {
		const [x, z, rightX, rightZ] = world.path.axis.subarray(4 * row, 4 * row + 4);
		return [x + offset * rightX, z + offset * rightZ];
	};
	const visit = (kind: StructureKind, after = 0) => {
		const structure = world.structures.next(kind, after);
		world.path.extendRows(structure.to + 400);
		world.follow(...at((structure.from + structure.to) >> 1));
		while (world.build());
		return structure;
	};
	return { world, alive, at, visit };
}

const siteOf = ({ path, structures, shape }: RoadWorld) => ({ path, structures, halfWidth: shape.halfWidth, paved: 5 });

describe.each(PLACES)("pontes e túneis: $name $landscape $seed", (place) => {
	it("uma por trecho, alternadas, de tamanho razoável e longe da largada", () => {
		const { world } = createWorld(place);
		let row = 0;
		let last: StructureKind | null = null;
		for (let i = 0; i < 12; i++) {
			const [bridge, tunnel] = (["bridge", "tunnel"] as const).map((kind) => world.structures.next(kind, row));
			const next = bridge.from < tunnel.from ? bridge : tunnel;
			expect(next.kind).not.toBe(last);
			expect(next.from % SPAN_ROWS).toBe(0);
			expect(next.to % SPAN_ROWS).toBe(0);
			const length = (next.to - next.from) * ROW_STEP;
			expect(length).toBeGreaterThanOrEqual(32);
			expect(length).toBeLessThanOrEqual(700);
			if (row === 0) expect(next.from * ROW_STEP).toBeGreaterThan(1500);
			else expect((next.from - row) * ROW_STEP).toBeLessThan(4200);
			last = next.kind;
			row = next.to;
		}
	});

	it.each(["bridge", "tunnel"] as const)("%s: as rodas só encontram a pista, do começo ao fim", (kind) => {
		const { world, at, visit } = createWorld(place);
		const { from, to } = visit(kind);
		const sample = createSurfaceSample();
		const edge = place.shape.halfWidth + 2;
		for (let row = from - 20; row <= to + 20; row++) {
			for (let offset = -edge; offset <= edge; offset += edge / 4) {
				const road = world.path.height(row) - world.path.bank(row) * offset;
				expect(world.sample(...at(row, offset), road + 1, sample)).toBe(true);
				expect(Math.abs(sample.height - road)).toBeLessThan(0.03);
			}
		}
	});

	it("sobre o túnel há morro acima do teto, e as bocas ficam abertas", () => {
		const { world, at, visit } = createWorld(place);
		const { from, to } = visit("tunnel");
		const { roof, inner } = world.structures.tunnel;
		const sample = createSurfaceSample();
		for (let row = from + 5; row <= to - 5; row++) {
			for (const offset of [-inner, 0, inner]) {
				world.sample(...at(row, offset), Infinity, sample);
				expect(sample.height - world.path.height(row)).toBeGreaterThan(roof - 1.5);
			}
		}
		expect(world.structures.shelter(from)).toBe(0);
		expect(world.structures.shelter((from + to) >> 1)).toBe(1);
	});

	it("sob a ponte o chão fica abaixo do tabuleiro", () => {
		const { world, at, visit } = createWorld(place);
		const { from, to } = visit("bridge");
		const sample = createSurfaceSample();
		let deepest = 0;
		for (let row = from + 4; row <= to - 4; row++) {
			for (const offset of [-place.shape.halfWidth, 0, place.shape.halfWidth]) {
				const road = world.path.height(row) - world.path.bank(row) * offset;
				expect(world.sample(...at(row, offset), road - 1, sample)).toBe(true);
				deepest = Math.max(deepest, road - sample.height);
			}
		}
		expect(deepest).toBeGreaterThan(13);
	});

	it.each(["bridge", "tunnel"] as const)("%s: toda face desenhada aponta para o lado da normal", (kind) => {
		const { world, visit } = createWorld(place);
		const { from, to } = visit(kind);
		const [x, z] = world.path.axis.subarray(4 * from);
		const mesh = buildStructures(siteOf(world), from - 30, to + 30, { x, z }).mesh!;
		const { positions, normals, indices } = mesh;
		for (let i = 0; i < indices.length; i += 3) {
			const [a, b, c] = [0, 1, 2].map((corner) => 3 * indices[i + corner]);
			const edge = (to_: number, from_: number) =>
				[0, 1, 2].map((k) => positions[to_ + k] - positions[from_ + k]);
			const [u, v] = [edge(b, a), edge(c, a)];
			const face = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
			const area = Math.hypot(...face);
			if (area < 1e-5) continue;
			const along = [a, b, c].map((at) => face.reduce((sum, f, k) => sum + f * normals[at + k], 0) / area);
			expect(Math.min(...along)).toBeGreaterThan(0.5);
		}
	});

	it("dois trechos da via desenham e seguram o mesmo que um só, sem repetir nem faltar", () => {
		const { world, visit } = createWorld(place);
		const { from, to } = visit("tunnel");
		const [start, middle, end] = [from - 120, ((from + to) >> 1) | 1, to + 120];
		const origin = { x: 0, z: 0 };
		const triangles = (a: number, b: number) =>
			buildStructures(siteOf(world), a, b, origin).mesh?.indices.length ?? 0;
		const whole = triangles(start, end);
		const halves = triangles(start, middle) + triangles(middle, end);
		// a emenda acrescenta no máximo uma linha de faces
		expect(halves).toBeGreaterThanOrEqual(whole);
		expect(halves - whole).toBeLessThan(600);
		const { boxes } = buildStructures(siteOf(world), from, to, origin);
		for (const { position, halfExtents, rotation } of boxes) {
			expect(Math.min(halfExtents.x, halfExtents.y, halfExtents.z)).toBeGreaterThan(0);
			expect(Math.hypot(rotation.x, rotation.y, rotation.z, rotation.w)).toBeCloseTo(1, 6);
			expect(Number.isFinite(position.y)).toBe(true);
		}
	});
});

it("um túnel é o mesmo em qualquer ordem de geração", () => {
	const [near, far] = [createWorld(PLACES[0]), createWorld(PLACES[0])];
	const wanted = near.world.structures.next("tunnel", 0);
	far.world.structures.next("bridge", 9000);
	far.world.follow(9000, 0);
	expect(far.world.structures.next("tunnel", 0)).toEqual(wanted);
});
