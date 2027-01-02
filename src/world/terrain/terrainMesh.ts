import { CELL_SIZE } from "../../core/coordinates";
import type { TerrainChunk } from "../RoadWorld";
import type { CoarserLevel } from "../meshLevels";
import TerrainGrid, { Mouth } from "./TerrainGrid";

/** Quanto o colisor fica abaixo do piso (m): as rodas seguem a consulta, e ele só segura a lataria */
const COLLIDER_DROP = 0.05;
/** Debaixo da pista o terreno já está mais fundo que ela; ali o colisor sobe este tanto (m) */
const COLLIDER_RISE_UNDER_ROAD = 0.01;

export interface TerrainMeshData {
	/** x, y, z a partir do canto do quadrado (m) */
	positions: Float32Array;
	normals: Float32Array;
	/** Areia de duna (0–255); null onde não há */
	sand: Uint8Array | null;
	indices: Uint16Array;
	/** Os mesmos vértices em menos triângulos, para quando o pedaço está longe; do mais fino ao mais grosso */
	coarser: CoarserLevel<Uint16Array>[];
}

/** Quadrado de alturas para o motor de física */
export interface TerrainColliderData {
	/** Centro no mundo (m) */
	x: number;
	z: number;
	/** Lado (m) e quadrados por lado */
	size: number;
	quads: number;
	/** z varia primeiro (m) */
	heights: Float32Array;
	/** Onde há a boca de um túnel, que um quadrado de alturas não deixa aberta: triângulos, com x e z a partir do centro */
	opened: { positions: Float32Array; indices: Uint32Array } | null;
}

/** Quadrados por lado que cada nível mais leve junta num só */
const COARSER = [2, 4];

/** Há terreno para desenhar ou tocar neste quadrado da grade? Nos quadros, os que têm célula fina são dela */
function isOpen({ grid, holes }: TerrainChunk, ix: number, iz: number): boolean {
	if (holes.length === 0) return true;
	const perCell = CELL_SIZE / grid.step;
	return !holes[Math.floor(ix / perCell) * Math.sqrt(holes.length) + Math.floor(iz / perCell)];
}

/** Malha de um pedaço do terreno, sem o que a pista ou uma célula mais fina cobre; null se não sobra nada */
export function buildTerrainMesh(chunk: TerrainChunk): TerrainMeshData | null {
	const { heights, normals, covered, quads, step } = chunk.grid;
	const line = quads + 1;
	const positions = new Float32Array(line * line * 3);
	for (let ix = 0, at = 0; ix < line; ix++) {
		for (let iz = 0; iz < line; iz++, at++) {
			positions[3 * at] = ix * step;
			positions[3 * at + 1] = heights[at];
			positions[3 * at + 2] = iz * step;
		}
	}
	const indices = new Uint16Array(quads * quads * 6);
	let count = 0;
	for (let ix = 0; ix < quads; ix++) {
		for (let iz = 0; iz < quads; iz++) {
			if (!isOpen(chunk, ix, iz) || chunk.grid.isOpening(ix, iz)) continue;
			const corner = iz + ix * line;
			const opposite = corner + line + 1;
			if (covered[corner] && covered[opposite] && covered[corner + 1] && covered[corner + line]) continue;
			indices[count++] = corner;
			indices[count++] = corner + 1;
			indices[count++] = corner + line;
			indices[count++] = corner + line;
			indices[count++] = corner + 1;
			indices[count++] = opposite;
		}
	}
	if (count === 0) return null;
	const coarser = COARSER.map((size) => buildCoarser(chunk, size));
	return { positions, normals, sand: chunk.grid.sand, indices: indices.subarray(0, count), coarser };
}

/**
 * Junta `size` x `size` quadrados num leque em volta do ponto central. Onde há pista, vão ou borda do pedaço, o lado do
 * leque passa por todos os pontos finos: nunca sobra fresta, e nenhum pedaço precisa saber o nível do vizinho.
 */
function buildCoarser(chunk: TerrainChunk, size: number): CoarserLevel<Uint16Array> {
	const { grid } = chunk;
	const { quads, covered, heights } = grid;
	const line = quads + 1;
	const half = size / 2;
	const blocks = quads / size;
	const plain = new Uint8Array(blocks * blocks);
	const isPlain = (bx: number, bz: number) =>
		bx >= 0 && bz >= 0 && bx < blocks && bz < blocks && plain[bz + bx * blocks] === 1;
	for (let bx = 0; bx < blocks; bx++) {
		for (let bz = 0; bz < blocks; bz++) {
			let open = true;
			for (let ix = bx * size; ix <= (bx + 1) * size && open; ix++)
				for (let iz = bz * size; iz <= (bz + 1) * size && open; iz++) {
					open = !covered[iz + ix * line];
					if (open && ix < (bx + 1) * size && iz < (bz + 1) * size)
						open = isOpen(chunk, ix, iz) && !grid.isOpening(ix, iz);
				}
			plain[bz + bx * blocks] = open ? 1 : 0;
		}
	}

	const indices = new Uint16Array(quads * quads * 6);
	let count = 0;
	let error = 0;
	const add = (a: number, b: number, c: number) => {
		indices[count++] = a;
		indices[count++] = b;
		indices[count++] = c;
	};
	for (let bx = 0; bx < blocks; bx++) {
		for (let bz = 0; bz < blocks; bz++) {
			const first = bz * size + bx * size * line;
			if (!isPlain(bx, bz)) {
				for (let i = 0; i < size; i++)
					for (let j = 0; j < size; j++) {
						const corner = first + j + i * line;
						if (!isOpen(chunk, bx * size + i, bz * size + j)) continue;
						if (grid.isOpening(bx * size + i, bz * size + j)) continue;
						const opposite = corner + line + 1;
						if (covered[corner] && covered[opposite] && covered[corner + 1] && covered[corner + line])
							continue;
						add(corner, corner + 1, corner + line);
						add(corner + line, corner + 1, opposite);
					}
				continue;
			}
			const center = first + half + half * line;
			// os quatro lados, no sentido que deixa a face para cima: de onde saem, para onde vão e quem está do outro lado
			const sides = [
				[first, 1, isPlain(bx - 1, bz)],
				[first + size, line, isPlain(bx, bz + 1)],
				[first + size + size * line, -1, isPlain(bx + 1, bz)],
				[first + size * line, -line, isPlain(bx, bz - 1)],
			] as const;
			for (const [from, along, joined] of sides) {
				const step = joined ? size : 1;
				for (let i = 0; i < size; i += step) add(center, from + i * along, from + (i + step) * along);
			}
			error = Math.max(error, blockError(heights, line, first, size));
		}
	}
	return { indices: indices.slice(0, count), error };
}

/** Maior diferença de altura (m) entre os pontos de um bloco e o leque de quatro triângulos que o substitui */
function blockError(heights: Float32Array, line: number, first: number, size: number): number {
	const half = size / 2;
	const center = heights[first + half + half * line];
	let error = 0;
	for (let i = -half; i <= half; i++) {
		for (let j = -half; j <= half; j++) {
			const out = Math.max(Math.abs(i), Math.abs(j));
			if (out === 0) continue;
			// o ponto da borda na mesma direção, entre os dois cantos daquele lado
			const alongX = Math.abs(i) < out;
			const t = ((alongX ? i : j) / out + 1) / 2;
			const start = alongX ? first + (j > 0 ? size : 0) : first + (i > 0 ? size * line : 0);
			const end = start + (alongX ? size * line : size);
			const edge = heights[start] + t * (heights[end] - heights[start]);
			const flat = center + (out / half) * (edge - center);
			error = Math.max(error, Math.abs(heights[first + half + j + (half + i) * line] - flat));
		}
	}
	return error;
}

/** Colisores de um pedaço do terreno: um por quadrado de 128 m que é dele */
export function buildTerrainColliders(chunk: TerrainChunk): TerrainColliderData[] {
	const { grid } = chunk;
	const quads = CELL_SIZE / grid.step;
	const colliders: TerrainColliderData[] = [];
	for (let fromX = 0; fromX < grid.quads; fromX += quads) {
		for (let fromZ = 0; fromZ < grid.quads; fromZ += quads) {
			if (!isOpen(chunk, fromX, fromZ)) continue;
			const heights = colliderHeights(grid, fromX, fromZ, quads);
			colliders.push({
				x: grid.x + fromX * grid.step + CELL_SIZE / 2,
				z: grid.z + fromZ * grid.step + CELL_SIZE / 2,
				size: CELL_SIZE,
				quads,
				heights,
				opened: grid.mouth?.includes(Mouth.ROOF) ? openedTriangles(grid, heights) : null,
			});
		}
	}
	return colliders;
}

/** As alturas de uma célula inteira em triângulos, sem o vão do túnel */
function openedTriangles(grid: TerrainGrid, heights: Float32Array): NonNullable<TerrainColliderData["opened"]> {
	const { quads, step } = grid;
	const line = quads + 1;
	const positions = new Float32Array(3 * heights.length);
	heights.forEach((height, at) => {
		const ix = Math.floor(at / line);
		positions.set([(ix - quads / 2) * step, height, (at - ix * line - quads / 2) * step], 3 * at);
	});
	const indices = new Uint32Array(6 * quads * quads);
	let count = 0;
	for (let ix = 0; ix < quads; ix++) {
		for (let iz = 0; iz < quads; iz++) {
			if (grid.isOpening(ix, iz)) continue;
			const corner = iz + ix * line;
			indices.set([corner, corner + 1, corner + line, corner + line, corner + 1, corner + line + 1], count);
			count += 6;
		}
	}
	return { positions, indices: indices.slice(0, count) };
}

function colliderHeights(grid: TerrainGrid, fromX: number, fromZ: number, quads: number): Float32Array {
	const heights = new Float32Array((quads + 1) * (quads + 1));
	for (let ix = 0, at = 0; ix <= quads; ix++) {
		for (let iz = 0; iz <= quads; iz++, at++) {
			const point = fromZ + iz + (fromX + ix) * (grid.quads + 1);
			heights[at] = grid.heights[point] + (grid.covered[point] ? COLLIDER_RISE_UNDER_ROAD : -COLLIDER_DROP);
		}
	}
	return heights;
}
