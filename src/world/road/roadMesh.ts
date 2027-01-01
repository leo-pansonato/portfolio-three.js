import { RoadStrip, ZONE_CHANNELS } from "./RoadStrip";

/**
 * Quanto a malha do chassi fica abaixo do piso das rodas (m): os triângulos cortam as depressões por cima da curva, e
 * sem a folga o raio das rodas os encontraria antes do piso
 */
const COLLIDER_DROP = 0.05;

/** Múltiplo comum das repetições da pintura (12 m do tracejado, 3 m da zebra) e do comprimento dos trechos (m) */
const PAINT_PERIOD = 3072;

/** Malha de triângulos de uma via, com a face para cima. Posições em eixos do mundo */
export interface RoadMeshData {
	/** x, y, z (m) */
	readonly positions: Float32Array;
	/** Posição ao longo do eixo e distância a ele (m) */
	readonly roadCoords: Float32Array;
	/** Areia, zebra, desgaste e falta de luz do dia (0–1) */
	readonly zones: Float32Array;
	readonly indices: Uint32Array;
}

/**
 * Triângulos da via com a mesma forma que as rodas sentem (RoadSurface): Catmull-Rom entre linhas, reta entre colunas.
 * @param subdivisions vãos desenhados entre duas linhas da grade: mais vãos aproximam melhor a curva
 * @param drop quanto abaixar a malha (m)
 * @param origin ponto do mundo que fica em (0, 0) na malha (m): longe dele, o vértice perderia precisão
 */
export function buildRoadMesh(
	strip: RoadStrip,
	subdivisions: number,
	drop = 0,
	origin: Readonly<{ x: number; z: number }> = { x: 0, z: 0 },
): RoadMeshData {
	const { rows, columns, axis, offsets, heights, firstSpan, rowStep } = strip;
	// a pintura se repete a cada tanto: perto de zero, a posição ao longo da via cabe com folga num vértice
	const start = (strip.start + firstSpan * rowStep) % PAINT_PERIOD;
	// a primeira linha se repete no fim: a posição ao longo da via não pode voltar a zero no meio de um triângulo
	const lines = strip.spans * subdivisions + 1;
	const count = lines * columns;
	const positions = new Float32Array(count * 3);
	const roadCoords = new Float32Array(count * 2);
	const zones = new Float32Array(count * ZONE_CHANNELS);

	for (let line = 0, vertex = 0; line < lines; line++) {
		const row = (firstSpan + Math.floor(line / subdivisions)) % rows;
		const u = (line % subdivisions) / subdivisions;
		const next = (row + 1) % rows;
		const from = row * columns;
		const to = next * columns;
		const before = ((row + rows - 1) % rows) * columns;
		const after = ((row + 2) % rows) * columns;
		const x = axis[row * 4] + u * (axis[next * 4] - axis[row * 4]);
		const z = axis[row * 4 + 1] + u * (axis[next * 4 + 1] - axis[row * 4 + 1]);
		const rightX = axis[row * 4 + 2] + u * (axis[next * 4 + 2] - axis[row * 4 + 2]);
		const rightZ = axis[row * 4 + 3] + u * (axis[next * 4 + 3] - axis[row * 4 + 3]);
		const along = start + (line * rowStep) / subdivisions;
		for (let column = 0; column < columns; column++, vertex++) {
			const a = heights[before + column];
			const b = heights[from + column];
			const c = heights[to + column];
			const d = heights[after + column];
			const height = b + 0.5 * u * (c - a + u * (2 * a - 5 * b + 4 * c - d + u * (3 * (b - c) + d - a)));
			const offset = offsets[from + column] + u * (offsets[to + column] - offsets[from + column]);
			positions[vertex * 3] = x - origin.x + offset * rightX;
			positions[vertex * 3 + 1] = height - drop;
			positions[vertex * 3 + 2] = z - origin.z + offset * rightZ;
			roadCoords[vertex * 2] = along;
			roadCoords[vertex * 2 + 1] = offset;
			for (let i = 0; i < ZONE_CHANNELS; i++) {
				const zone = strip.zones[(from + column) * ZONE_CHANNELS + i];
				zones[vertex * ZONE_CHANNELS + i] = zone + u * (strip.zones[(to + column) * ZONE_CHANNELS + i] - zone);
			}
		}
	}

	const indices = new Uint32Array((lines - 1) * (columns - 1) * 6);
	for (let i = 0, line = 0; line < lines - 1; line++) {
		for (let column = 0; column < columns - 1; column++) {
			const vertex = line * columns + column;
			const ahead = vertex + columns;
			indices[i++] = vertex;
			indices[i++] = vertex + 1;
			indices[i++] = ahead;
			indices[i++] = ahead;
			indices[i++] = vertex + 1;
			indices[i++] = ahead + 1;
		}
	}
	return { positions, roadCoords, zones, indices };
}

/** Malha que segura o chassi e os objetos; as rodas não a usam (RoadSurface) */
export function buildRoadCollider(strip: RoadStrip): RoadMeshData {
	return buildRoadMesh(strip, 1, COLLIDER_DROP);
}
