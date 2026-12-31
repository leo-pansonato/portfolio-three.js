import { CELL_SIZE } from "../../core/coordinates";
import RoadPath, { ROW_STEP } from "../road/RoadPath";
import { SHOULDER_OFFSET } from "../road/RoadStrip";
import Relief from "./Relief";
import TerrainGrid from "./TerrainGrid";

/** Lado de um quadro distante (m) e as grades (m) de perto e de longe da estrada */
export const TILE_SIZE = 256;
const NEAR_STEP = 2;
const FAR_STEP = 16;
/** Até onde do eixo a estrada pode mudar o terreno (m) */
export const REACH = 96;
/** Quanto o terreno passa por baixo da pista (m) */
const ROAD_COVER = 0.06;
/** Faixa plana depois do acostamento (m); dali o aterro desce 1 m a cada 2 e o corte sobe 1 m a cada 1,5 */
const VERGE = 1.5;
const FILL_SLOPE = 2;
const CUT_SLOPE = 1.5;
/** Alturas são guardadas em milímetros */
const QUANTUM = 1000;
/** Linhas do eixo entre tentativas ao procurar a mais próxima de um ponto */
const SEARCH_ROWS = 12;

/**
 * Terreno da estrada sem fim: relevo natural, moldado à via até onde ela alcança. Quadrados junto dela têm grade fina
 * (células); o resto, grossa (quadros). Cada um depende só da semente e do lugar, nunca da ordem em que é pedido.
 */
export default class Terrain {
	private readonly shoulder: number;
	/** Resultado de `shape`: o ponto está por baixo da pista */
	private underRoad = false;

	constructor(
		private readonly relief: Relief,
		private readonly path: RoadPath,
		halfWidth: number,
	) {
		this.shoulder = halfWidth + SHOULDER_OFFSET;
	}

	/** A célula (índices globais) está ao alcance da estrada? */
	isNear(i: number, j: number): boolean {
		const [from, to] = this.rowsNear(i * CELL_SIZE, (i + 1) * CELL_SIZE);
		const { axis } = this.path;
		for (let row = from; row <= to; row += 4) {
			const dx = Math.max(i * CELL_SIZE - axis[4 * row], 0, axis[4 * row] - (i + 1) * CELL_SIZE);
			const dz = Math.max(j * CELL_SIZE - axis[4 * row + 1], 0, axis[4 * row + 1] - (j + 1) * CELL_SIZE);
			if (dx * dx + dz * dz <= REACH * REACH) return true;
		}
		return false;
	}

	/** Célula junto da estrada, em grade fina */
	buildCell(i: number, j: number): TerrainGrid {
		const grid = new TerrainGrid(i * CELL_SIZE, j * CELL_SIZE, NEAR_STEP, CELL_SIZE / NEAR_STEP);
		const [from, to] = this.rowsNear(grid.x, grid.x + CELL_SIZE);
		this.fill(grid, (x, z) => this.shape(x, z, from, to));
		// a borda com um quadro distante segue as retas dele: nenhuma fresta
		const { heights, quads } = grid;
		const line = quads + 1;
		const ratio = FAR_STEP / NEAR_STEP;
		for (const [near, first, stride] of [
			[this.isNear(i - 1, j), 0, 1],
			[this.isNear(i + 1, j), quads * line, 1],
			[this.isNear(i, j - 1), 0, line],
			[this.isNear(i, j + 1), quads, line],
		] as const) {
			if (near) continue;
			for (let point = 0; point < quads; point++) {
				const rest = point % ratio;
				if (rest === 0) continue;
				const start = heights[first + (point - rest) * stride];
				const end = heights[first + (point - rest + ratio) * stride];
				heights[first + point * stride] = start + (rest / ratio) * (end - start);
			}
		}
		return grid;
	}

	/** Quadro distante, em grade grossa e sem a estrada: onde houver células, são elas que valem */
	buildTile(i: number, j: number): TerrainGrid {
		const grid = new TerrainGrid(i * TILE_SIZE, j * TILE_SIZE, FAR_STEP, TILE_SIZE / FAR_STEP);
		this.fill(grid, (x, z) => this.relief.height(x, z));
		return grid;
	}

	/** Alturas e normais; um anel a mais em volta deixa as normais iguais às do vizinho */
	private fill(grid: TerrainGrid, height: (x: number, z: number) => number): void {
		const { step, quads, heights, normals, covered } = grid;
		const line = quads + 3;
		const values = new Float64Array(line * line);
		for (let ix = 0, at = 0; ix < line; ix++) {
			for (let iz = 0; iz < line; iz++, at++) {
				this.underRoad = false;
				const x = grid.x + (ix - 1) * step;
				const z = grid.z + (iz - 1) * step;
				values[at] = Math.round(height(x, z) * QUANTUM) / QUANTUM;
				if (this.underRoad && ix > 0 && iz > 0 && ix <= quads + 1 && iz <= quads + 1)
					covered[iz - 1 + (ix - 1) * (quads + 1)] = 1;
			}
		}
		for (let ix = 0, point = 0; ix <= quads; ix++) {
			for (let iz = 0; iz <= quads; iz++, point++) {
				const at = iz + 1 + (ix + 1) * line;
				heights[point] = values[at];
				const slopeX = (values[at + line] - values[at - line]) / (2 * step);
				const slopeZ = (values[at + 1] - values[at - 1]) / (2 * step);
				const scale = 1 / Math.sqrt(1 + slopeX * slopeX + slopeZ * slopeZ);
				normals[3 * point] = -slopeX * scale;
				normals[3 * point + 1] = scale;
				normals[3 * point + 2] = -slopeZ * scale;
			}
		}
	}

	/** Linhas da via que podem alcançar a faixa de x entre `minX` e `maxX` (m), já com perfil */
	private rowsNear(minX: number, maxX: number): [from: number, to: number] {
		const { path } = this;
		path.extendTo(maxX + REACH);
		const to = path.rowAt(maxX + REACH);
		path.extendRows(to + 2);
		return [path.rowAt(minX - REACH), to];
	}

	/** Altura do terreno em (x, z) moldado às linhas `from` a `to` da via */
	private shape(x: number, z: number, from: number, to: number): number {
		const natural = this.relief.height(x, z);
		const { axis } = this.path;
		let best = Infinity;
		let nearest = from;
		for (let row = from; row <= to; row += SEARCH_ROWS) {
			const dx = x - axis[4 * row];
			const dz = z - axis[4 * row + 1];
			const distance = dx * dx + dz * dz;
			if (distance < best) {
				best = distance;
				nearest = row;
			}
		}
		// a linha tentada pode estar a meio passo da mais próxima
		const reach = REACH + 0.5 * SEARCH_ROWS * ROW_STEP;
		if (best > reach * reach) return natural;

		// anda pela tangente até o pé da perpendicular; a frente da via é a direita girada −90°
		let row = nearest;
		let along = 0;
		for (let i = 0; i < 4; i++) {
			const at = 4 * row;
			along = ((x - axis[at]) * axis[at + 3] - (z - axis[at + 1]) * axis[at + 2]) / ROW_STEP;
			const next = Math.max(from, Math.min(to, row + Math.round(along)));
			if (next === row) break;
			row = next;
		}
		const at = 4 * row;
		const dx = x - axis[at];
		const dz = z - axis[at + 1];
		const offset = dx * axis[at + 2] + dz * axis[at + 3];
		const beyond = Math.abs(along) > 1 ? Math.sqrt(dx * dx + dz * dz) : Math.abs(offset);
		if (beyond > REACH) return natural;

		const { shoulder, path } = this;
		const across = Math.max(-shoulder, Math.min(shoulder, offset));
		const road = path.height(Math.max(0, row + Math.max(-1, Math.min(1, along)))) - path.bank(row) * across;
		const base = road - ROAD_COVER;
		if (beyond <= shoulder + VERGE) {
			this.underRoad = beyond < shoulder - 0.6 && Math.abs(along) <= 1;
			return base;
		}
		const out = beyond - shoulder - VERGE;
		return Math.max(base - out / FILL_SLOPE, Math.min(base + out / CUT_SLOPE, natural));
	}
}
