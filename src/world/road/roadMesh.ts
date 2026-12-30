import { RoadStrip, ZONE_CHANNELS } from "./RoadStrip";

/**
 * Quanto a malha do chassi fica abaixo do piso das rodas (m): os triângulos cortam as depressões por cima da curva, e
 * sem a folga o raio das rodas os encontraria antes do piso
 */
const COLLIDER_DROP = 0.05;

/** Malha de triângulos de uma via, com a face para cima. Posições em eixos do mundo */
export interface RoadMeshData {
	/** x, y, z (m) */
	readonly positions: Float32Array;
	/** Posição ao longo do eixo e distância a ele (m) */
	readonly roadCoords: Float32Array;
	/** Areia, zebra e desgaste (0–1) */
	readonly zones: Float32Array;
	readonly indices: Uint32Array;
}

/**
 * Triângulos da via com a mesma forma que as rodas sentem (RoadSurface): Catmull-Rom entre linhas, reta entre colunas.
 * @param subdivisions vãos desenhados entre duas linhas da grade: mais vãos aproximam melhor a curva
 * @param drop quanto abaixar a malha (m)
 */
export function buildRoadMesh(strip: RoadStrip, subdivisions: number, drop = 0): RoadMeshData {
	const { rows, columns, axis, offsets, heights } = strip;
	// a primeira linha se repete no fim: a posição ao longo da via não pode voltar a zero no meio de um triângulo
	const lines = rows * subdivisions + 1;
	const count = lines * columns;
	const positions = new Float32Array(count * 3);
	const roadCoords = new Float32Array(count * 2);
	const zones = new Float32Array(count * ZONE_CHANNELS);

	for (let line = 0; line < lines; line++) {
		const row = Math.floor(line / subdivisions) % rows;
		const u = (line % subdivisions) / subdivisions;
		const next = (row + 1) % rows;
		const before = (row + rows - 1) % rows;
		const after = (row + 2) % rows;
		const mix = (i: number) => axis[row * 4 + i] + u * (axis[next * 4 + i] - axis[row * 4 + i]);
		for (let column = 0; column < columns; column++) {
			const vertex = line * columns + column;
			const [a, b, c, d] = [before, row, next, after].map((r) => heights[r * columns + column]);
			const height = b + 0.5 * u * (c - a + u * (2 * a - 5 * b + 4 * c - d + u * (3 * (b - c) + d - a)));
			const from = offsets[row * columns + column];
			const offset = from + u * (offsets[next * columns + column] - from);
			positions.set([mix(0) + offset * mix(2), height - drop, mix(1) + offset * mix(3)], vertex * 3);
			roadCoords.set([(line * strip.rowStep) / subdivisions, offset], vertex * 2);
			for (let i = 0; i < ZONE_CHANNELS; i++) {
				const [w0, w1] = [row, next].map((r) => strip.zones[(r * columns + column) * ZONE_CHANNELS + i]);
				zones[vertex * ZONE_CHANNELS + i] = w0 + u * (w1 - w0);
			}
		}
	}

	const indices = new Uint32Array((lines - 1) * (columns - 1) * 6);
	for (let i = 0, line = 0; line < lines - 1; line++) {
		for (let column = 0; column < columns - 1; column++, i += 6) {
			const vertex = line * columns + column;
			const ahead = vertex + columns;
			indices.set([vertex, vertex + 1, ahead, ahead, vertex + 1, ahead + 1], i);
		}
	}
	return { positions, roadCoords, zones, indices };
}

/** Malha que segura o chassi e os objetos; as rodas não a usam (RoadSurface) */
export function buildRoadCollider(strip: RoadStrip): RoadMeshData {
	return buildRoadMesh(strip, 1, COLLIDER_DROP);
}
