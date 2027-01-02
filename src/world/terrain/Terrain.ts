import { CELL_SIZE } from "../../core/coordinates";
import RoadPath, { ROW_STEP } from "../road/RoadPath";
import { SHOULDER_OFFSET } from "../road/RoadStrip";
import { hillAt } from "../road/Hills";
import { stage } from "../biomes/BiomeMap";
import Structures, { Landforms, Structure } from "../structures/Structures";
import Dunes from "./Dunes";
import TerrainGrid, { Mouth } from "./TerrainGrid";

/** Lado de um quadro distante (m) e as grades (m) de perto e de longe da estrada */
export const TILE_SIZE = 256;
const NEAR_STEP = 2;
const FAR_STEP = 16;
/** Até onde do eixo a estrada pode mudar o terreno (m) */
export const REACH = 96;
/** Quanto o terreno passa por baixo da pista (m) */
const ROAD_COVER = 0.06;
/**
 * Faixa depois do acostamento que segue a inclinação da pista (m): mais larga que a diagonal da grade fina, para nenhum
 * triângulo do barranco avançar sobre ela. Dali o aterro desce 1 m a cada 2 e o corte sobe 1 m a cada 1,5
 */
const VERGE = 3;
const FILL_SLOPE = 2;
const CUT_SLOPE = 1.5;
/** Por baixo da pista de uma ponte (m): a espessura dela, alcançada aos poucos a partir da ponta */
const DECK_THICKNESS = 2;
/** O morro começa atrás do muro da boca do túnel (m), e sobe dali e dos lados do muro com estas inclinações */
const HILL_SETBACK = 3;
/** e só começa a subir mais isto adiante (m): a borda recortada do vão fica rente à laje da boca */
const HILL_LEDGE = 3;
const HILL_RISE = 1.2;
const MOUND_SLOPE = 1.5;
/** Folga (m) em volta do vão do túnel: a diagonal da grade fina, para nenhum triângulo da encosta entrar nele */
const MOUTH_MARGIN = 3;
/** As dunas do campo param à beira da via: começam a tantos metros do acostamento e já são inteiras nestes outros */
const DUNE_CLEARANCE = [3, 84] as const;
/** Altura de areia em que o chão já é só dela (m) */
const SAND_DEPTH = 2.5;
/** Alturas são guardadas em milímetros */
const QUANTUM = 1000;
/** Linhas do eixo entre tentativas ao procurar a mais próxima de um ponto, e até onde a tentada pode estar (m) */
const SEARCH_ROWS = 12;
const SEARCH_REACH = REACH + 0.5 * SEARCH_ROWS * ROW_STEP;

/**
 * Terreno da estrada sem fim: relevo natural, moldado à via até onde ela alcança. Quadrados junto dela têm grade fina
 * (células); o resto, grossa (quadros). Cada um depende só da semente e do lugar, nunca da ordem em que é pedido.
 */
export default class Terrain {
	private readonly shoulder: number;
	/** Resultado de `shape`: o ponto está por baixo da pista */
	private underRoad = false;
	/** Resultado de `shape`: de que lado da boca de um túnel o ponto está; 0 longe dela */
	private mouth: Mouth | 0 = 0;
	/** Resultado de `shape` e `open`: quanto de areia há no ponto (m) */
	private sand = 0;
	/** Resultado de `locate`: linha da via mais próxima, quantas linhas à frente dela e o lado e a distância do eixo (m) */
	private readonly place = { row: 0, along: 0, offset: 0, beyond: 0 };

	constructor(
		private readonly structures: Structures,
		private readonly path: RoadPath,
		halfWidth: number,
		private readonly dunes: Dunes,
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
		const near = this.structures.near(grid.x, grid.x + CELL_SIZE);
		this.fill(grid, (x, z) => this.shape(x, z, from, to, near));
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
		const near = this.structures.near(grid.x, grid.x + TILE_SIZE);
		this.fill(grid, (x, z) => this.open(x, z, near));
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
				this.mouth = 0;
				this.sand = 0;
				const x = grid.x + (ix - 1) * step;
				const z = grid.z + (iz - 1) * step;
				values[at] = Math.round(height(x, z) * QUANTUM) / QUANTUM;
				if (ix === 0 || iz === 0 || ix > quads + 1 || iz > quads + 1) continue;
				const point = iz - 1 + (ix - 1) * (quads + 1);
				if (this.underRoad) covered[point] = 1;
				if (this.sand > 0)
					(grid.sand ??= new Uint8Array(covered.length))[point] = 255 * Math.min(1, this.sand / SAND_DEPTH);
				if (this.mouth) (grid.mouth ??= new Uint8Array(covered.length))[point] = this.mouth;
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

	/**
	 * Linhas da via que podem alcançar a faixa de x entre `minX` e `maxX` (m), já com perfil. Começam num múltiplo do passo
	 * de busca: na divisa, dois quadrados tentam as mesmas linhas e chegam à mesma altura
	 */
	private rowsNear(minX: number, maxX: number): [from: number, to: number] {
		const { path } = this;
		path.extendTo(maxX + SEARCH_REACH);
		const to = path.rowAt(maxX + SEARCH_REACH);
		path.extendRows(to + 2);
		return [Math.floor(path.rowAt(minX - SEARCH_REACH) / SEARCH_ROWS) * SEARCH_ROWS, to];
	}

	/** Quantas linhas o ponto está à frente de uma linha da via; a frente é a direita girada −90° */
	private rowsAhead(row: number, x: number, z: number): number {
		const { axis } = this.path;
		const at = 4 * row;
		return ((x - axis[at]) * axis[at + 3] - (z - axis[at + 1]) * axis[at + 2]) / ROW_STEP;
	}

	/** Distância de (x, z) ao fim do acostamento (m; negativa sobre a via); Infinity fora do alcance da estrada e sobre um túnel */
	roadClearance(x: number, z: number): number {
		const [from, to] = this.rowsNear(x, x);
		if (!this.locate(x, z, from, to)) return Infinity;
		const structure = this.structures.at(this.place.row);
		if (structure?.kind === "tunnel" && this.inside(structure) >= HILL_SETBACK) return Infinity;
		return this.place.beyond - this.shoulder;
	}

	/** Quanto o lugar achado por `locate` já entrou numa estrutura, da ponta mais próxima (m) */
	private inside({ from, to }: Structure): number {
		const row = this.place.row + Math.max(-1, Math.min(1, this.place.along));
		return Math.max(0, Math.min(row - from, to - row)) * ROW_STEP;
	}

	/** Procura a via perto de (x, z), entre as linhas `from` e `to`, e guarda em `place`; false se está fora do alcance */
	private locate(x: number, z: number, from: number, to: number): boolean {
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
		if (best > SEARCH_REACH * SEARCH_REACH) return false;

		// anda pela tangente até o pé da perpendicular; entre duas linhas quase à mesma distância, tanto faz
		let row = nearest;
		let along = this.rowsAhead(row, x, z);
		for (let i = 0; i < 6 && Math.abs(along) > 0.75; i++) {
			row = Math.max(from, Math.min(to, row + Math.round(along)));
			along = this.rowsAhead(row, x, z);
		}
		const at = 4 * row;
		const dx = x - axis[at];
		const dz = z - axis[at + 1];
		const offset = dx * axis[at + 2] + dz * axis[at + 3];
		const beyond = Math.abs(along) > 1 ? Math.sqrt(dx * dx + dz * dz) : Math.abs(offset);
		if (beyond > REACH) return false;
		const { place } = this;
		place.row = row;
		place.along = along;
		place.offset = offset;
		place.beyond = beyond;
		return true;
	}

	/** Altura do terreno longe da via, com as dunas inteiras */
	private open(x: number, z: number, near: Landforms, share = 1): number {
		const dune = share > 0 ? share * this.dunes.height(x, z) : 0;
		this.sand = dune;
		for (const hill of near.hills) if (hill.dune) this.sand += hillAt(hill, x, z);
		return this.structures.height(x, z, near) + dune;
	}

	/** Altura do terreno em (x, z) moldado às linhas `from` a `to` da via */
	private shape(x: number, z: number, from: number, to: number, near: Landforms): number {
		if (!this.locate(x, z, from, to)) return this.open(x, z, near);
		const clear = this.place.beyond - this.shoulder;
		const natural = this.open(x, z, near, stage(clear, DUNE_CLEARANCE[0], DUNE_CLEARANCE[1]));
		const { shoulder, path } = this;
		const { row, along, offset, beyond } = this.place;
		const edge = shoulder + VERGE;
		const across = Math.max(-edge, Math.min(edge, offset));
		const road = path.height(Math.max(0, row + Math.max(-1, Math.min(1, along)))) - path.bank(row) * across;
		const base = road - ROAD_COVER;
		const structure = this.structures.at(row);
		if (structure) {
			const inside = this.inside(structure);
			if (structure.kind === "bridge") return this.underBridge(natural, base, inside, Math.max(0, beyond - edge));
			const { inner } = this.structures.tunnel;
			if (beyond <= inner + MOUTH_MARGIN) this.mouth = inside < HILL_SETBACK ? Mouth.FLOOR : Mouth.ROOF;
			if (inside >= HILL_SETBACK) return this.overTunnel(natural, base, inside - HILL_SETBACK, beyond);
		}
		if (beyond <= edge) {
			this.underRoad = beyond < shoulder - 0.6 && Math.abs(along) <= 1;
			return base;
		}
		const out = beyond - edge;
		return Math.max(base - out / FILL_SLOPE, Math.min(base + out / CUT_SLOPE, natural));
	}

	/** Chão do vale; junto das pontas da ponte, o aterro da estrada que desce em cone; ao lado, o corte se a encosta é mais alta */
	private underBridge(natural: number, base: number, inside: number, out: number): number {
		const deck = base - Math.min(DECK_THICKNESS, 0.5 * inside);
		return Math.min(deck + out / CUT_SLOPE, Math.max(natural, deck - (inside + out) / FILL_SLOPE));
	}

	/** Morro sobre o túnel: sobe do alto do muro da boca, e dos lados dele, até o relevo */
	private overTunnel(natural: number, base: number, inside: number, beyond: number): number {
		const { roof, portal } = this.structures.tunnel;
		const cut = base + Math.max(0, beyond - this.shoulder - VERGE) / CUT_SLOPE;
		const mound = base + roof - MOUND_SLOPE * Math.max(0, beyond - portal);
		const hill = Math.min(natural, Math.max(cut, mound) + HILL_RISE * Math.max(0, inside - HILL_LEDGE));
		return beyond <= portal ? Math.max(hill, base + roof) : hill;
	}
}
