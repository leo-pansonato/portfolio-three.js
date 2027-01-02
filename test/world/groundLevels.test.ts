import * as THREE from "three";
import { describe, expect, it } from "vitest";
import GroundDetail from "../../src/render/GroundDetail";
import type { TerrainChunk } from "../../src/world/RoadWorld";
import TerrainGrid from "../../src/world/terrain/TerrainGrid";
import { buildTerrainMesh, TerrainMeshData } from "../../src/world/terrain/terrainMesh";

const QUADS = 64;
const LINE = QUADS + 1;

/** Morros suaves com uma faixa de pista na diagonal */
function createChunk(height = (x: number, z: number) => 4 * Math.sin(x / 30) * Math.cos(z / 40)): TerrainChunk {
	const grid = new TerrainGrid(0, 0, 2, QUADS);
	for (let ix = 0; ix < LINE; ix++)
		for (let iz = 0; iz < LINE; iz++) {
			grid.heights[iz + ix * LINE] = height(2 * ix, 2 * iz);
			grid.covered[iz + ix * LINE] = Math.abs(ix - iz - 5) < 4 ? 1 : 0;
		}
	return { kind: "cell", grid, holes: [], plants: [] } as unknown as TerrainChunk;
}

/** Lados que só um triângulo usa: a borda da malha */
function border(indices: Uint16Array): Set<string> {
	const edges = new Set<string>();
	for (let i = 0; i < indices.length; i += 3)
		for (let j = 0; j < 3; j++) {
			const from = indices[i + j];
			const to = indices[i + ((j + 1) % 3)];
			if (!edges.delete(`${to},${from}`)) edges.add(`${from},${to}`);
		}
	return edges;
}

/** Área vista de cima (m²); negativa se alguma face aponta para baixo */
function area({ positions }: TerrainMeshData, indices: Uint16Array): number {
	let sum = 0;
	for (let i = 0; i < indices.length; i += 3) {
		const [a, b, c] = [0, 1, 2].map((j) => 3 * indices[i + j]);
		const up =
			(positions[b + 2] - positions[a + 2]) * (positions[c] - positions[a]) -
			(positions[b] - positions[a]) * (positions[c + 2] - positions[a + 2]);
		if (up <= 0) return -1;
		sum += up / 2;
	}
	return sum;
}

describe("níveis do chão", () => {
	it("os mais leves têm a mesma borda do inteiro, sem fresta nem face virada, e bem menos triângulos", () => {
		const mesh = buildTerrainMesh(createChunk())!;
		const outline = border(mesh.indices);
		mesh.coarser.forEach(({ indices, error }, i) => {
			expect(border(indices)).toEqual(outline);
			expect(area(mesh, indices)).toBeCloseTo(area(mesh, mesh.indices), 1);
			expect(indices.length).toBeLessThan(mesh.indices.length * [0.65, 0.4][i]);
			expect(error).toBeGreaterThan(0);
			expect(error).toBeLessThan([0.02, 0.07][i]);
		});
	});

	it("longe desenha o leve, perto volta ao inteiro, e um degrau no terreno segura o inteiro por mais tempo", () => {
		const detail = new GroundDetail(2000);
		const place = (chunk: TerrainChunk) => {
			const data = buildTerrainMesh(chunk)!;
			const geometry = new THREE.BufferGeometry();
			geometry.setAttribute("position", new THREE.BufferAttribute(data.positions, 3));
			geometry.setIndex(new THREE.BufferAttribute(data.indices, 1));
			detail.add(new THREE.Mesh(geometry), data.coarser);
			return { range: geometry.drawRange, fine: data.indices.length };
		};
		const smooth = place(createChunk());
		const cliff = place(createChunk((x) => (x > 61 ? 3 : 0)));
		expect(smooth.range.count).toBe(smooth.fine);
		detail.follow(-400, 64);
		expect(smooth.range.start).toBeGreaterThan(smooth.fine);
		expect(cliff.range.count).toBe(cliff.fine);
		detail.follow(-20, 64);
		expect(smooth.range).toMatchObject({ start: 0, count: smooth.fine });
	});
});
