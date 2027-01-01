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

	it("o terreno ao lado de uma ponte não tem paredão", () => {
		const { world, at, visit } = createWorld(place);
		let row = 0;
		for (let i = 0; i < 6; i++) {
			const { from, to } = visit("bridge", row);
			const sample = createSurfaceSample();
			const heightAt = (x: number, z: number) => (world.sample(x, z, Infinity, sample) ? sample.height : NaN);
			for (let line = from - 6; line <= to + 6; line += 2) {
				for (const side of [1, -1]) {
					for (let offset = place.shape.halfWidth + 6; offset < 110; offset += 2) {
						const step = heightAt(...at(line, side * offset)) - heightAt(...at(line, side * (offset + 2)));
						expect(Math.abs(step)).toBeLessThan(6);
					}
				}
			}
			row = to;
		}
	});

	it("o guarda-corpo que leva à ponte continua na linha da mureta", () => {
		const { world, visit } = createWorld(place);
		const { from, to } = visit("bridge");
		const { path } = world;
		const { boxes } = buildStructures(siteOf(world), from - 12, to + 12, { x: 0, z: 0 });
		for (const end of [from, to]) {
			/** Distância do eixo à face de dentro das caixas finas que cobrem uma linha */
			const faces = (row: number) => {
				const [x, z, rightX, rightZ] = path.axis.subarray(4 * row, 4 * row + 4);
				return boxes.flatMap(({ position, halfExtents }) => {
					const [dx, dz] = [position.x - x, position.z - z];
					const ahead = Math.abs(dx * rightZ - dz * rightX);
					if (ahead > halfExtents.x || halfExtents.z > 1) return [];
					return [Math.abs(dx * rightX + dz * rightZ) - halfExtents.z];
				});
			};
			const inner = [...faces(end - 2), ...faces(end + 2)];
			expect(inner.length).toBeGreaterThanOrEqual(4);
			expect(Math.max(...inner) - Math.min(...inner)).toBeLessThan(0.15);
		}
	});

	it("a foto do concreto não volta ao começo no meio de um trecho", () => {
		const { world } = createWorld(place);
		const { from, to } = world.structures.next("bridge", 0);
		world.path.extendRows(to + 400);
		// a repetição cai de 1536 em 1536 linhas: procura uma ponte ou um túnel por cima de uma delas
		let row = from;
		for (let i = 0; i < 200; i++) {
			const [bridge, tunnel] = (["bridge", "tunnel"] as const).map((kind) => world.structures.next(kind, row));
			const next = bridge.from < tunnel.from ? bridge : tunnel;
			row = next.to;
			const wrap = 1536 * Math.ceil(next.from / 1536);
			if (wrap <= next.from + 2 || wrap >= next.to - 2) continue;
			world.path.extendRows(next.to + 400);
			const { coords, indices } = buildStructures(siteOf(world), next.from, next.to, { x: 0, z: 0 }).mesh!;
			let longest = 0;
			for (let at = 0; at < indices.length; at += 3) {
				const along = [0, 1, 2].map((corner) => coords[2 * indices[at + corner]]);
				longest = Math.max(longest, Math.max(...along) - Math.min(...along));
			}
			expect(longest).toBeLessThan(200);
			return;
		}
		throw new Error("nenhuma estrutura sobre a repetição");
	});

	it("quem passa por baixo da ponte ou por cima do túnel não está na via", () => {
		const { world, at, visit } = createWorld(place);
		const sample = createSurfaceSample();
		const direction = { x: 0, z: 0 };
		for (const kind of ["bridge", "tunnel"] as const) {
			const { from, to } = visit(kind);
			const middle = (from + to) >> 1;
			const [x, z] = at(middle);
			const road = world.path.height(middle);
			expect(world.roadDirection({ x, y: road + 0.6, z }, 1, direction)).toBe(true);
			expect(world.sample(x, z, kind === "bridge" ? road - 2 : Infinity, sample)).toBe(true);
			expect(world.roadDirection({ x, y: sample.height + 0.6, z }, 1, direction)).toBe(false);
		}
	});

	it("a boca do túnel segura por cima e fica livre por baixo", () => {
		const { world, visit } = createWorld(place);
		const { from, to } = visit("tunnel");
		const { roof, crown } = world.structures.tunnel;
		const { boxes } = buildStructures(siteOf(world), from, to, { x: 0, z: 0 });
		for (const end of [from, to]) {
			const [x, z, rightX, rightZ] = world.path.axis.subarray(4 * end, 4 * end + 4);
			const road = world.path.height(end);
			const over = boxes.filter(({ position, halfExtents }) => {
				const [dx, dz] = [position.x - x, position.z - z];
				const onAxis = Math.abs(dx * rightX + dz * rightZ) < 1 && Math.abs(dx * rightZ - dz * rightX) < 4;
				return onAxis && position.y - halfExtents.y > road + crown;
			});
			expect(over).toHaveLength(2);
			const tops = over.map(({ position, halfExtents }) => position.y + halfExtents.y - road);
			expect(Math.min(...tops)).toBeCloseTo(roof, 3);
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
