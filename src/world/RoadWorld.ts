import { CELL_SIZE, SEGMENT_LENGTH } from "../core/coordinates";
import { random } from "../core/random";
import { BIOMES, LandscapeId } from "../data/biomes/biomes";
import { copyMaterial, MutableMaterial } from "../data/surfaces";
import { Vec3Like } from "../physics/PhysicsWorld";
import { COUNTRY_ROAD, LANE_WIDTH, PAVED_EDGE, RoadShape } from "../data/world/roads";
import BiomeMap, { createBiomeBlend, stage } from "./biomes/BiomeMap";
import { Plant, PlantingGround, scatter } from "./biomes/scatter";
import { ROAD_WEAR_SYSTEM } from "./randomSystems";
import RoadPath, { ROW_STEP } from "./road/RoadPath";
import { buildRoadSegment, RoadStrip } from "./road/RoadStrip";
import RoadSurface from "./road/RoadSurface";
import { SurfaceProbe, SurfaceSample } from "./SurfaceProbe";
import { BuiltStructures, buildStructures } from "./structures/structureMesh";
import Structures from "./structures/Structures";
import Dunes from "./terrain/Dunes";
import Mountains from "./terrain/Mountains";
import Relief from "./terrain/Relief";
import Terrain, { TILE_SIZE } from "./terrain/Terrain";
import TerrainGrid from "./terrain/TerrainGrid";

/** Até onde o mundo existe em volta do carro (m); além disso a névoa já o cobriu */
const VIEW = 800;
/** Um pedaço só é descartado quando passa disto além da vista (m), para não ir e voltar na divisa */
const KEEP = 160;
/** O que está a menos disto do carro não pode faltar (m) */
const URGENT = 200;
/** Quanto o carro anda entre uma revisão e outra do que falta (m) */
const REVIEW_STEP = 32;
const SEGMENT_ROWS = SEGMENT_LENGTH / ROW_STEP;
const CELLS_PER_TILE = TILE_SIZE / CELL_SIZE;

/** Trecho de 256 m da via */
export interface RoadChunk {
	readonly kind: "road";
	readonly strip: RoadStrip;
	readonly surface: RoadSurface;
	/** Pontes, túneis e guarda-corpos dele; posições a partir da primeira linha de `strip` */
	readonly structures: BuiltStructures;
}
/** Quadrado do terreno: célula fina junto da via ou quadro grosso, com os buracos onde há células */
export interface TerrainChunk {
	readonly kind: "cell" | "tile";
	readonly grid: TerrainGrid;
	/** Só no quadro: quais das células dele (z variando primeiro) são finas */
	readonly holes: readonly boolean[];
	/** Árvores e pedras dele */
	readonly plants: readonly Plant[];
}
export type WorldChunk = RoadChunk | TerrainChunk;

/** Quem desenha e dá colisão ao mundo; cada pedaço entra uma vez e sai uma vez */
export interface WorldSink {
	add(chunk: WorldChunk): void;
	remove(chunk: WorldChunk): void;
}

/** Pedaço que falta: índices no tipo dele e distância ao carro (m) */
interface Wanted {
	readonly kind: WorldChunk["kind"];
	readonly i: number;
	readonly j: number;
	readonly distance: number;
}

/** Metade dos índices possíveis em cada eixo (2^25): dois cabem num inteiro exato */
const KEY_HALF = 33554432;

/** Índices globais de um quadrado num número só, sem repetir */
function keyOf(i: number, j: number): number {
	return (i + KEY_HALF) * 2 * KEY_HALF + (j + KEY_HALF);
}

/**
 * Mundo da estrada sem fim em volta do carro: gera o que entra na vista, um pedaço por vez e do mais perto para o mais
 * longe, e esquece o que ficou para trás. A mesma semente dá sempre o mesmo mundo, em qualquer ordem.
 * As posições recebidas são as da simulação; `origin` diz onde o zero dela fica no mundo.
 */
export default class RoadWorld implements SurfaceProbe {
	/** Lugar do zero da simulação no mundo (m); inteiros, para a soma ser exata */
	readonly origin = { x: 0, z: 0 };
	readonly path: RoadPath;
	readonly biomes: BiomeMap;
	readonly structures: Structures;
	/** Relevo sem a via, as ladeiras e as dunas */
	readonly relief: Relief;
	readonly mountains: Mountains;
	private readonly terrain: Terrain;
	private readonly chunks = {
		road: new Map<number, RoadChunk>(),
		cell: new Map<number, TerrainChunk>(),
		tile: new Map<number, TerrainChunk>(),
	};
	/** O que falta, do mais longe para o mais perto: o próximo é o último */
	private wanted: Wanted[] = [];
	private readonly focus = { x: NaN, z: NaN };
	private readonly slope = { x: 0, z: 0 };
	private readonly global = { x: 0, y: 0, z: 0 };
	private readonly blend = createBiomeBlend();

	constructor(
		private readonly seed: number,
		private readonly sink: WorldSink,
		readonly shape: RoadShape = COUNTRY_ROAD,
		landscape: LandscapeId = "campo",
	) {
		this.biomes = new BiomeMap(seed, landscape);
		const relief = (this.relief = new Relief(seed, this.biomes));
		this.path = new RoadPath(seed, relief, shape);
		this.mountains = new Mountains(seed, this.path, this.biomes);
		this.structures = new Structures(seed, this.path, relief, shape.halfWidth);
		this.terrain = new Terrain(this.structures, this.path, shape.halfWidth, new Dunes(seed, this.biomes));
	}

	/** Pedaços que ainda faltam na vista */
	get pending(): number {
		return this.wanted.length;
	}

	/** Diz onde o carro está; o que não pode faltar perto dele é gerado na hora */
	follow(localX: number, localZ: number): void {
		const x = localX + this.origin.x;
		const z = localZ + this.origin.z;
		const moved = Math.max(Math.abs(x - this.focus.x), Math.abs(z - this.focus.z));
		if (moved < REVIEW_STEP) return;
		this.focus.x = x;
		this.focus.z = z;
		this.forget(x, z);
		this.wanted = this.review(x, z);
		while (this.wanted.length > 0 && this.wanted[this.wanted.length - 1].distance < URGENT) this.build();
	}

	/** Gera o próximo pedaço que falta; false se não falta nenhum */
	build(): boolean {
		const next = this.wanted.pop();
		if (!next) return false;
		const { kind, i, j } = next;
		if (kind === "road") this.add(this.chunks.road, i, this.buildRoad(i));
		else if (kind === "cell") {
			const grid = this.terrain.buildCell(i, j);
			const chunk: TerrainChunk = { kind, grid, holes: [], plants: this.plant(grid, []) };
			this.add(this.chunks.cell, keyOf(i, j), chunk);
		} else {
			const grid = this.terrain.buildTile(i, j);
			const holes = this.holes(i, j);
			const chunk: TerrainChunk = { kind, grid, holes, plants: this.plant(grid, holes) };
			this.add(this.chunks.tile, keyOf(i, j), chunk);
		}
		return true;
	}

	/** Descarta tudo */
	clear(): void {
		for (const kind of ["road", "cell", "tile"] as const) {
			for (const chunk of this.chunks[kind].values()) this.sink.remove(chunk);
			this.chunks[kind].clear();
		}
		this.wanted = [];
		this.focus.x = NaN;
	}

	sample(localX: number, localZ: number, maxY: number, out: SurfaceSample): boolean {
		const x = localX + this.origin.x;
		const z = localZ + this.origin.z;
		const chunk = this.terrainAt(x, z);
		let found = false;
		if (chunk) {
			const height = chunk.grid.height(x, z, this.slope);
			if (height <= maxY) {
				found = true;
				out.height = height;
				const scale = 1 / Math.sqrt(1 + this.slope.x * this.slope.x + this.slope.z * this.slope.z);
				out.normal.x = -this.slope.x * scale;
				out.normal.y = scale;
				out.normal.z = -this.slope.z * scale;
				this.groundMaterial(x, out);
			}
		}
		for (const { surface } of this.chunks.road.values()) found = surface.sampleOver(found, x, z, maxY, out);
		return found;
	}

	/**
	 * Plantas baixas de um quadrado perto da câmera; posições no mundo. null se o terreno dele ainda não existe
	 * @param amount fração delas (0–1)
	 */
	undergrowth(minX: number, minZ: number, size: number, amount: number): Plant[] | null {
		const chunk = this.terrainAt(minX + size / 2, minZ + size / 2);
		if (!chunk) return null;
		// só nas células: nos quadros distantes ninguém as vê
		if (chunk.kind !== "cell") return [];
		return scatter(this.seed, this.biomes, "undergrowth", minX, minZ, size, this.planting(chunk), amount);
	}

	private terrainAt(x: number, z: number): TerrainChunk | undefined {
		return (
			this.chunks.cell.get(keyOf(Math.floor(x / CELL_SIZE), Math.floor(z / CELL_SIZE))) ??
			this.chunks.tile.get(keyOf(Math.floor(x / TILE_SIZE), Math.floor(z / TILE_SIZE)))
		);
	}

	/** Piso natural em `x`, misturado na transição entre duas paisagens */
	private groundMaterial(x: number, out: MutableMaterial): void {
		const { from, to, t } = this.biomes.at(x, this.blend);
		const before = BIOMES[from].ground;
		copyMaterial(before, out);
		if (t === 0) return;
		const after = BIOMES[to].ground;
		const turned = stage(t, 0.1, 0.6);
		out.grip += turned * (after.grip - before.grip);
		out.rollingCoefficient += turned * (after.rollingCoefficient - before.rollingCoefficient);
		out.roughness += turned * (after.roughness - before.roughness);
		out.looseness += turned * (after.looseness - before.looseness);
	}

	private planting({ grid, kind }: Pick<TerrainChunk, "grid" | "kind">): PlantingGround {
		return {
			height: (x, z, slope) => grid.height(x, z, slope),
			sand: (x, z) => grid.sandAt(x, z),
			roadClearance: (x, z) => (kind === "cell" ? this.terrain.roadClearance(x, z) : Infinity),
		};
	}

	/** Árvores e pedras de um pedaço do terreno; onde há célula fina, são dela */
	private plant(grid: TerrainGrid, holes: readonly boolean[]): Plant[] {
		const size = grid.quads * grid.step;
		const kind = size === CELL_SIZE ? "cell" : "tile";
		const plants = scatter(this.seed, this.biomes, "scatter", grid.x, grid.z, size, this.planting({ grid, kind }));
		if (!holes.includes(true)) return plants;
		const cellOf = (value: number, min: number) => Math.floor((value - min) / CELL_SIZE);
		return plants.filter(({ x, z }) => !holes[cellOf(x, grid.x) * CELLS_PER_TILE + cellOf(z, grid.z)]);
	}

	roadDirection(position: Readonly<Vec3Like>, margin: number, out: { x: number; z: number }): boolean {
		const { global, origin } = this;
		global.x = position.x + origin.x;
		global.y = position.y;
		global.z = position.z + origin.z;
		for (const { surface } of this.chunks.road.values())
			if (surface.roadDirection(global, margin, out)) return true;
		return false;
	}

	private add<T extends WorldChunk>(chunks: Map<number, T>, key: number, chunk: T): void {
		chunks.set(key, chunk);
		this.sink.add(chunk);
	}

	private buildRoad(index: number): RoadChunk {
		const { path, structures } = this;
		const { halfWidth, lanes } = this.shape;
		const paved = (lanes * LANE_WIDTH) / 2 + PAVED_EDGE;
		// a linha 0 da via não tem anterior
		const from = index * SEGMENT_ROWS + 1;
		// um pouco além do fim: o guarda-corpo olha adiante para não acabar na divisa
		path.extendRows(from + SEGMENT_ROWS + 32);
		const { axis } = path;
		const strip = buildRoadSegment(from, SEGMENT_ROWS, ROW_STEP, halfWidth, (row, out) => {
			out.x = axis[4 * row];
			out.z = axis[4 * row + 1];
			out.rightX = axis[4 * row + 2];
			out.rightZ = axis[4 * row + 3];
			out.height = path.height(row);
			out.bank = path.bank(row);
			out.shelter = structures.shelter(row);
			// sobre uma estrutura a via acaba na mureta
			out.apron = structures.at(row) ? 0.4 : 1.5;
			this.weather(row, axis[4 * row], out);
		});
		const [x, z] = strip.axis;
		const built = buildStructures({ path, structures, halfWidth, paved }, from, from + SEGMENT_ROWS, { x, z });
		return { kind: "road", strip, surface: new RoadSurface(strip), structures: built };
	}

	/** Areia e desgaste de uma linha da via: os da paisagem, em trechos de dezenas de metros */
	private weather(row: number, x: number, out: { sand: number; worn: number }): void {
		const { from, to, t } = this.biomes.at(x, this.blend);
		const mix = (key: "sand" | "worn", turned: number) =>
			BIOMES[from].road[key] + turned * (BIOMES[to].road[key] - BIOMES[from].road[key]);
		const sand = mix("sand", stage(t, 0.3, 0.8));
		const worn = mix("worn", stage(t, 0.2, 0.7));
		// o vento não leva areia para dentro de um túnel
		out.sand = sand > 0 ? sand * this.stretch(row, 24, 0) * (1 - this.structures.shelter(row)) : 0;
		out.worn = worn > 0 ? worn * this.stretch(row, 40, 1) : 0;
	}

	/** Ruído suave de 0 a 1 ao longo da via, com um sorteio a cada `rows` linhas */
	private stretch(row: number, rows: number, channel: number): number {
		const at = Math.floor(row / rows);
		const before = random(this.seed, ROAD_WEAR_SYSTEM, at, channel, 0);
		const after = random(this.seed, ROAD_WEAR_SYSTEM, at + 1, channel, 0);
		return before + stage(row / rows - at, 0, 1) * (after - before);
	}

	private holes(i: number, j: number): boolean[] {
		const holes: boolean[] = [];
		for (let cellI = 0; cellI < CELLS_PER_TILE; cellI++)
			for (let cellJ = 0; cellJ < CELLS_PER_TILE; cellJ++)
				holes.push(this.terrain.isNear(i * CELLS_PER_TILE + cellI, j * CELLS_PER_TILE + cellJ));
		return holes;
	}

	private forget(x: number, z: number): void {
		const limit = VIEW + KEEP;
		for (const kind of ["cell", "tile"] as const) {
			const chunks = this.chunks[kind];
			for (const [key, chunk] of chunks) {
				if (distanceToSquare(x, z, chunk.grid.x, chunk.grid.z, TILE_SIZE) <= limit) continue;
				chunks.delete(key);
				this.sink.remove(chunk);
			}
		}
		for (const [index, chunk] of this.chunks.road) {
			if (this.distanceToRoad(index, x, z) <= limit) continue;
			this.chunks.road.delete(index);
			this.sink.remove(chunk);
		}
	}

	/** O que falta em volta de (x, z), do mais longe para o mais perto */
	private review(x: number, z: number): Wanted[] {
		const wanted: Wanted[] = [];
		const first = (value: number) => Math.floor((value - VIEW) / TILE_SIZE);
		const last = (value: number) => Math.floor((value + VIEW) / TILE_SIZE);
		for (let i = first(x); i <= last(x); i++) {
			for (let j = first(z); j <= last(z); j++) {
				if (distanceToSquare(x, z, i * TILE_SIZE, j * TILE_SIZE, TILE_SIZE) > VIEW) continue;
				if (!this.chunks.tile.has(keyOf(i, j)))
					wanted.push({
						kind: "tile",
						i,
						j,
						distance: distanceToSquare(x, z, i * TILE_SIZE, j * TILE_SIZE, TILE_SIZE),
					});
				for (let cellI = i * CELLS_PER_TILE; cellI < (i + 1) * CELLS_PER_TILE; cellI++) {
					for (let cellJ = j * CELLS_PER_TILE; cellJ < (j + 1) * CELLS_PER_TILE; cellJ++) {
						if (this.chunks.cell.has(keyOf(cellI, cellJ)) || !this.terrain.isNear(cellI, cellJ)) continue;
						const distance = distanceToSquare(x, z, cellI * CELL_SIZE, cellJ * CELL_SIZE, CELL_SIZE);
						wanted.push({ kind: "cell", i: cellI, j: cellJ, distance });
					}
				}
			}
		}
		const { path } = this;
		path.extendTo(x + VIEW);
		const to = Math.floor(path.rowAt(x + VIEW) / SEGMENT_ROWS);
		path.extendRows((to + 1) * SEGMENT_ROWS + 1);
		for (let index = Math.floor(path.rowAt(x - VIEW) / SEGMENT_ROWS); index <= to; index++) {
			if (this.chunks.road.has(index)) continue;
			const distance = this.distanceToRoad(index, x, z);
			if (distance <= VIEW) wanted.push({ kind: "road", i: index, j: 0, distance });
		}
		return wanted.sort((a, b) => b.distance - a.distance);
	}

	/** Distância (m) de um ponto a um trecho da via já traçado, com folga de meio passo da busca */
	private distanceToRoad(index: number, x: number, z: number): number {
		const { axis } = this.path;
		const step = SEGMENT_ROWS / 8;
		let nearest = Infinity;
		for (let row = index * SEGMENT_ROWS; row <= (index + 1) * SEGMENT_ROWS; row += step) {
			const dx = axis[4 * row] - x;
			const dz = axis[4 * row + 1] - z;
			nearest = Math.min(nearest, dx * dx + dz * dz);
		}
		return Math.max(0, Math.sqrt(nearest) - 0.5 * step * ROW_STEP);
	}
}

function distanceToSquare(x: number, z: number, minX: number, minZ: number, size: number): number {
	const dx = Math.max(minX - x, 0, x - minX - size);
	const dz = Math.max(minZ - z, 0, z - minZ - size);
	return Math.sqrt(dx * dx + dz * dz);
}
