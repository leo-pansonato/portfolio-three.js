import RoadPath, { ROW_STEP } from "../road/RoadPath";
import { SHOULDER_OFFSET } from "../road/RoadStrip";
import { buildWires, CROSSARM, INSULATOR, POLE, POLE_OFFSET, polesBetween, WIRES } from "./powerLine";
import Structures, { SPAN_ROWS, Structure, TunnelSection } from "./Structures";

/** Ponto de um perfil: distância ao eixo e altura sobre a pista (m) */
type ProfilePoint = readonly [offset: number, height: number];

/** O que se constrói num trecho da via, desenhado de uma vez */
export interface StructureMeshData {
	/** x, y, z a partir da origem pedida (m) */
	readonly positions: Float32Array;
	readonly normals: Float32Array;
	/** Posição na superfície (m): ao longo da via e em volta do perfil */
	readonly coords: Float32Array;
	/** Na seção da via: distância ao eixo, altura sobre a pista (m) e a normal nesses dois sentidos */
	readonly sections: Float32Array;
	/** Aço (0 = concreto), luz própria e falta de luz do dia (0–1) */
	readonly traits: Float32Array;
	readonly indices: Uint32Array;
}

/** Caixa que segura o carro */
export interface StructureBox {
	/** Centro, a partir da mesma origem da malha (m) */
	readonly position: { x: number; y: number; z: number };
	/** x aponta para a frente da via */
	readonly rotation: { x: number; y: number; z: number; w: number };
	/** Metades do comprimento, da altura e da espessura (m) */
	readonly halfExtents: { x: number; y: number; z: number };
}

/** Mureta New Jersey, do pé para fora, a partir da face interna (m) */
const BARRIER: readonly ProfilePoint[] = [
	[0, 0.03],
	[0, 0.08],
	[0.13, 0.33],
	[0.24, 1],
	[0.46, 1],
];
/** A mureta avança isto sobre o acostamento (m) */
const BARRIER_OVERLAP = 0.1;
/** O acostamento vira calçada de concreto: cobre isto do asfalto, a esta altura da pista (m) */
const WALKWAY = { overlap: 0.12, height: 0.03 };
/** Viga de borda e fundo do tabuleiro (m abaixo da pista), e quanto do tabuleiro o fundo ocupa */
const BEAM_DEPTH = 1.1;
const GIRDER_DEPTH = 1.9;
const GIRDER_WIDTH = 0.6;
/** Pilares: distância entre eles (linhas), metade do comprimento (m) e vão abaixo do qual não há (m) */
const PILLAR_ROWS = 16;
const PILLAR_HALF = 0.75;
const PILLAR_MIN = 3;
/** Espessura do muro das bocas, quanto passa do morro e quanto entra no chão (m); moldura em volta do vão */
const PORTAL = { depth: 1.4, parapet: 0.8, foot: 3, frame: 0.7, relief: 0.35 };
/** Laje atrás do muro, até onde o morro já cobre o túnel (m) */
const PORTAL_SLAB = 7;
const ARCH_STEPS = 14;
/** Guarda-corpo onde o chão ao lado da via desce mais que isto (m), medido a esta distância do acostamento (m) */
const RAIL_DROP = 3;
const RAIL_PROBE = 9;
/** Decidido a cada tantas linhas, olhando tantos pedaços para cada lado: nem buracos, nem pedaços soltos */
const RAIL_ROWS = 4;
const RAIL_SPREAD = 2;
/** Da borda do acostamento à face do guarda-corpo (m): a mesma da mureta, para quem raspa num não bater na ponta da outra */
const RAIL_OFFSET = -BARRIER_OVERLAP;
/** Perfil da lâmina */
const RAIL: readonly ProfilePoint[] = [
	[0.05, 0.44],
	[0, 0.5],
	[0.06, 0.6],
	[0, 0.7],
	[0.05, 0.76],
];
const POST = { half: 0.06, top: 0.74, foot: 0.6 };
/** Corpos: comprimento (linhas), espessura (m), quanto o da pista fica abaixo do piso das rodas (m), e altura acima da pista na ponte, no túnel e no guarda-corpo (m) */
const SOLID = { rows: 4, thickness: 1, drop: 0.05, foot: 0.6, bridge: 1.15, tunnel: 3, rail: 0.95 };

/** Seção das peças fora dos túneis, que nenhuma lâmpada ilumina */
const FAR_FROM_LAMPS = [0, 0, 0, 1] as const;
const CONCRETE = [0, 0] as const;
const STEEL = [1, 0] as const;
const LIGHT = [0, 1] as const;

/** Junta as faces; posições em relação à via ou no mundo */
class MeshBuilder {
	private readonly positions: number[] = [];
	private readonly normals: number[] = [];
	private readonly coords: number[] = [];
	private readonly sections: number[] = [];
	private readonly traits: number[] = [];
	private readonly indices: number[] = [];

	constructor(
		private readonly path: RoadPath,
		private readonly structures: Structures,
		private readonly origin: Readonly<{ x: number; z: number }>,
	) {}

	build(): StructureMeshData | null {
		if (this.indices.length === 0) return null;
		return {
			positions: Float32Array.from(this.positions),
			normals: Float32Array.from(this.normals),
			coords: Float32Array.from(this.coords),
			sections: Float32Array.from(this.sections),
			traits: Float32Array.from(this.traits),
			indices: Uint32Array.from(this.indices),
		};
	}

	/**
	 * Estica um perfil ao longo da via. Com os pontos da direita para a esquerda, a face olha para cima.
	 * @param smooth normais contínuas, para arcos
	 */
	sweep(
		rows: readonly number[],
		profile: readonly ProfilePoint[],
		traits: readonly [number, number],
		smooth = false,
	): void {
		const { axis } = this.path;
		const sides: [number, number][] = [];
		for (let i = 1; i < profile.length; i++) {
			const across = profile[i][0] - profile[i - 1][0];
			const up = profile[i][1] - profile[i - 1][1];
			const length = Math.sqrt(across * across + up * up);
			sides.push([up / length, -across / length]);
		}
		const normalAt = (side: number, point: number): readonly [number, number] => {
			const other = sides[point === side ? side - 1 : side + 1];
			if (!smooth || !other) return sides[side];
			const sum = [sides[side][0] + other[0], sides[side][1] + other[1]];
			const length = Math.sqrt(sum[0] * sum[0] + sum[1] * sum[1]);
			return [sum[0] / length, sum[1] / length];
		};
		// a repetição vale para o trecho inteiro: no meio dele, a foto voltaria ao começo de uma linha para a outra
		const period = Math.floor((rows[0] * ROW_STEP) / COORD_PERIOD) * COORD_PERIOD;
		let around = 0;
		for (let side = 0; side < sides.length; side++) {
			const [a, b] = [profile[side], profile[side + 1]];
			const width = Math.sqrt((b[0] - a[0]) * (b[0] - a[0]) + (b[1] - a[1]) * (b[1] - a[1]));
			const first = this.positions.length / 3;
			for (const row of rows) {
				const at = 4 * row;
				const [rightX, rightZ] = [axis[at + 2], axis[at + 3]];
				const height = this.path.height(row);
				const bank = this.path.bank(row);
				const shelter = this.structures.shelter(row);
				for (const [point, [offset, lift], v] of [
					[side, a, around],
					[side + 1, b, around + width],
				] as const) {
					const [out, up] = normalAt(side, point);
					this.vertex(
						axis[at] + offset * rightX,
						height - bank * offset + lift,
						axis[at + 1] + offset * rightZ,
						out * rightX,
						up,
						out * rightZ,
						row * ROW_STEP - period,
						v,
						[offset, lift, out, up],
						traits,
						shelter,
					);
				}
			}
			for (let i = 0; i < rows.length - 1; i++) {
				const corner = first + 2 * i;
				this.indices.push(corner, corner + 2, corner + 1, corner + 1, corner + 2, corner + 3);
			}
			around += width;
		}
	}

	/** Quadrilátero plano, com os cantos em ordem anti-horária vistos da frente; (u, v) em metros */
	quad(
		corners: readonly (readonly [x: number, y: number, z: number, u: number, v: number])[],
		normal: readonly [number, number, number],
		traits: readonly [number, number],
	): void {
		const first = this.positions.length / 3;
		for (const [x, y, z, u, v] of corners) this.vertex(x, y, z, ...normal, u, v, FAR_FROM_LAMPS, traits, 0);
		this.indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
	}

	private vertex(
		x: number,
		y: number,
		z: number,
		normalX: number,
		normalY: number,
		normalZ: number,
		u: number,
		v: number,
		section: readonly [number, number, number, number],
		[steel, light]: readonly [number, number],
		shelter: number,
	): void {
		this.positions.push(x - this.origin.x, y, z - this.origin.z);
		this.normals.push(normalX, normalY, normalZ);
		this.coords.push(u, v);
		this.sections.push(...section);
		this.traits.push(steel, light, shelter);
	}
}

/** A posição ao longo da via recomeça a cada tanto (m), múltiplo da textura e da distância entre lâmpadas */
const COORD_PERIOD = 3072;

/** Lugar de uma linha da via, em que o que se constrói se apoia */
interface Frame {
	/** Ponto a `forward` m à frente, `offset` m à direita e `lift` m acima da pista */
	at(forward: number, offset: number, lift: number): [x: number, y: number, z: number];
	readonly forward: readonly [number, number, number];
	readonly right: readonly [number, number, number];
}

function frameAt(path: RoadPath, row: number): Frame {
	const [x, z, rightX, rightZ] = path.axis.subarray(4 * row, 4 * row + 4);
	const height = path.height(row);
	const bank = path.bank(row);
	return {
		at: (forward, offset, lift) => [
			x + forward * rightZ + offset * rightX,
			height - bank * offset + lift,
			z - forward * rightX + offset * rightZ,
		],
		forward: [rightZ, 0, -rightX],
		right: [rightX, 0, rightZ],
	};
}

/** Linhas de `from` a `to`, de duas em duas, com as pontas */
function everyOther(from: number, to: number): number[] {
	const rows = [from];
	for (let row = from + 2 - (from % 2); row < to; row += 2) rows.push(row);
	rows.push(to);
	return rows;
}

/** O outro lado da via: espelhado, e na ordem que mantém a face para fora */
function mirrored(profile: readonly ProfilePoint[]): ProfilePoint[] {
	return profile.map(([offset, height]): ProfilePoint => [-offset, height]).reverse();
}

function shifted(profile: readonly ProfilePoint[], offset: number): ProfilePoint[] {
	return profile.map(([out, height]): ProfilePoint => [out + offset, height]);
}

/** Da parede direita à esquerda, por cima */
function archProfile({ inner, spring, crown }: TunnelSection): ProfilePoint[] {
	const points: ProfilePoint[] = [[inner, -0.3]];
	for (let i = 0; i <= ARCH_STEPS; i++) {
		// meia-elipse pela parametrização racional do círculo: sem seno nem cosseno
		const t = (2 * i) / ARCH_STEPS - 1;
		const scale = 1 / (1 + t * t);
		points.push([-2 * t * scale * inner, spring + (1 - t * t) * scale * (crown - spring)]);
	}
	points.push([-inner, -0.3]);
	return points;
}

/** Via com pontes e túneis */
export interface StructureSite {
	readonly path: RoadPath;
	readonly structures: Structures;
	readonly halfWidth: number;
	/** Do eixo ao fim do asfalto (m) */
	readonly paved: number;
}

/** O trecho da via em construção */
interface BuildSite extends StructureSite {
	/** Chão natural num ponto do mundo (m), com vales e morros */
	ground(x: number, z: number): number;
}

interface RailRun {
	readonly side: 1 | -1;
	readonly start: number;
	end: number;
}

/** Pontes, túneis e guarda-corpos de um trecho da via */
export interface BuiltStructures {
	/** null se não há nada para desenhar */
	readonly mesh: StructureMeshData | null;
	readonly boxes: readonly StructureBox[];
	/** Fios da rede elétrica: pares de pontos, a partir da mesma origem (m) */
	readonly wires: Float32Array;
}

/**
 * Constrói o que há entre duas linhas da via
 * @param origin ponto do mundo que fica em (0, 0) na malha (m)
 */
export function buildStructures(
	site: StructureSite,
	from: number,
	to: number,
	origin: Readonly<{ x: number; z: number }>,
): BuiltStructures {
	const { path, structures } = site;
	// a via avança sempre para +X
	const near = structures.near(path.axis[4 * from], path.axis[4 * to]);
	const here: BuildSite = { ...site, ground: (x, z) => structures.height(x, z, near) };
	const pieces = structuresBetween(structures, from, to);
	const rails = [...railRuns(here, from, to, 1), ...railRuns(here, from, to, -1)];
	const poles = polesBetween(structures, from, to);
	const beside = site.halfWidth + SHOULDER_OFFSET + POLE_OFFSET;
	const wires = buildWires(structures, poles, (row, wire) => {
		const [x, y, z] = frameAt(path, row).at(0, beside + WIRES[wire], CROSSARM.top + INSULATOR.height);
		return [x - origin.x, y, z - origin.z];
	});
	return {
		mesh: buildMesh(here, pieces, rails, poles, origin),
		boxes: buildBoxes(here, pieces, rails, poles, origin),
		wires,
	};
}

/** Guarda-corpo neste lado (1 = direito), no pedaço de `RAIL_ROWS` linhas de número `block`? */
function needsRail({ path, structures, halfWidth, ground }: BuildSite, block: number, side: 1 | -1): boolean {
	const row = block * RAIL_ROWS;
	if (row < 0 || structures.at(row)) return false;
	// na chegada e na saída de uma ponte, ele leva à mureta
	for (const near of [-2 * RAIL_ROWS, 2 * RAIL_ROWS]) if (structures.at(row + near)?.kind === "bridge") return true;
	const offset = side * (halfWidth + SHOULDER_OFFSET + RAIL_PROBE);
	const { axis } = path;
	const drop =
		path.height(row) -
		path.bank(row) * side * halfWidth -
		ground(axis[4 * row] + offset * axis[4 * row + 2], axis[4 * row + 1] + offset * axis[4 * row + 3]);
	return drop > RAIL_DROP;
}

/** Linhas com guarda-corpo entre `from` e `to`, em trechos; cada pedaço decide sozinho, igual para os dois trechos da via */
function railRuns(site: BuildSite, from: number, to: number, side: 1 | -1): RailRun[] {
	const first = Math.floor(from / RAIL_ROWS);
	const last = Math.ceil(to / RAIL_ROWS);
	const needed: boolean[] = [];
	for (let block = first - RAIL_SPREAD; block <= last + RAIL_SPREAD; block++)
		needed.push(needsRail(site, block, side));
	const runs: RailRun[] = [];
	for (let block = first; block < last; block++) {
		const start = Math.max(from, block * RAIL_ROWS);
		const end = Math.min(to, (block + 1) * RAIL_ROWS);
		const around = needed.slice(block - first, block - first + 2 * RAIL_SPREAD + 1);
		if (start >= end || !around.includes(true) || site.structures.at(start + 1)) continue;
		const open = runs[runs.length - 1];
		if (open?.end === start) open.end = end;
		else runs.push({ side, start, end });
	}
	return runs;
}

/** As estruturas que passam entre duas linhas, com o pedaço de cada uma */
function structuresBetween(structures: Structures, from: number, to: number): Piece[] {
	const found = new Set<Structure>();
	for (let row = from; row <= to; row += SPAN_ROWS) {
		const structure = structures.at(row);
		if (structure) found.add(structure);
	}
	const last = structures.at(to);
	if (last) found.add(last);
	return [...found]
		.map((structure): Piece => [structure, Math.max(from, structure.from), Math.min(to, structure.to)])
		.filter(([, start, end]) => start < end);
}

/** Estrutura e as linhas dela que estão no trecho */
type Piece = readonly [structure: Structure, start: number, end: number];

function buildMesh(
	site: BuildSite,
	pieces: readonly Piece[],
	rails: readonly RailRun[],
	poles: readonly number[],
	origin: Readonly<{ x: number; z: number }>,
): StructureMeshData | null {
	const { path, structures, halfWidth } = site;
	const mesh = new MeshBuilder(path, structures, origin);
	const shoulder = halfWidth + SHOULDER_OFFSET;
	for (const [structure, start, end] of pieces) {
		const rows = everyOther(start, end);
		if (structure.kind === "bridge") addBridge(mesh, site, structure, start, end, rows, shoulder);
		else addTunnel(mesh, site, structure, start, end, rows, shoulder);
	}
	const blade = shifted(RAIL, shoulder + RAIL_OFFSET);
	for (const { side, start, end } of rails) {
		const front = side > 0 ? blade : mirrored(blade);
		const rows = everyOther(start, end);
		mesh.sweep(rows, front, STEEL);
		mesh.sweep(rows, [...front].reverse(), STEEL);
		for (let row = start + (start % 2); row < end; row += 2)
			addPost(mesh, frameAt(path, row), side * (shoulder + RAIL_OFFSET + 0.12));
	}
	for (const row of poles) addPole(mesh, frameAt(path, row), shoulder + POLE_OFFSET);
	return mesh.build();
}

function addBridge(
	mesh: MeshBuilder,
	{ path, paved, ground }: BuildSite,
	bridge: Structure,
	start: number,
	end: number,
	rows: readonly number[],
	shoulder: number,
): void {
	const barrier: ProfilePoint[] = [
		[paved - WALKWAY.overlap, WALKWAY.height],
		...shifted(BARRIER, shoulder - BARRIER_OVERLAP),
	];
	const edge = barrier[barrier.length - 1][0];
	const right: ProfilePoint[] = [
		...barrier,
		[edge, -BEAM_DEPTH],
		[edge - 0.5, -BEAM_DEPTH],
		[GIRDER_WIDTH * edge, -GIRDER_DEPTH],
	];
	// da calçada para fora, por baixo e até a outra calçada: ao contrário, para a face olhar para fora
	mesh.sweep(rows, [...right, ...mirrored(right)].reverse(), CONCRETE);

	const across = 0.5 * edge;
	for (let row = Math.ceil(start / PILLAR_ROWS) * PILLAR_ROWS; row < end; row += PILLAR_ROWS) {
		if (row - bridge.from < SPAN_ROWS || bridge.to - row < SPAN_ROWS) continue;
		const frame = frameAt(path, row);
		const [x, top, z] = frame.at(0, 0, -GIRDER_DEPTH + 0.1);
		const foot = ground(x, z);
		if (top - foot < PILLAR_MIN) continue;
		addColumn(mesh, frame, [-PILLAR_HALF, PILLAR_HALF], [-across, across], foot - top - 2, -GIRDER_DEPTH + 0.1);
	}
}

/** Quatro lados de um bloco em pé, entre duas distâncias à frente e duas ao lado da linha (m) */
function addColumn(
	mesh: MeshBuilder,
	{ at, forward, right }: Frame,
	[back, front]: readonly [number, number],
	[left, far]: readonly [number, number],
	depth: number,
	top: number,
	traits: readonly [number, number] = CONCRETE,
): void {
	const bottom = top + depth;
	const side = (
		a: readonly [number, number],
		b: readonly [number, number],
		width: number,
		normal: readonly [number, number, number],
	) =>
		mesh.quad(
			[
				[...at(a[0], a[1], bottom), 0, bottom],
				[...at(b[0], b[1], bottom), width, bottom],
				[...at(b[0], b[1], top), width, top],
				[...at(a[0], a[1], top), 0, top],
			],
			normal,
			traits,
		);
	const opposite = ([x, y, z]: readonly [number, number, number]) => [-x, -y, -z] as const;
	side([front, far], [front, left], far - left, forward);
	side([back, left], [back, far], far - left, opposite(forward));
	side([back, far], [front, far], front - back, right);
	side([front, left], [back, left], front - back, opposite(right));
}

function addPost(mesh: MeshBuilder, frame: Frame, offset: number): void {
	const { half, top, foot } = POST;
	addColumn(mesh, frame, [-half, half], [offset - half, offset + half], -top - foot, top, STEEL);
}

/** Poste de concreto que afina para cima, com a travessa e os isoladores */
function addPole(mesh: MeshBuilder, frame: Frame, offset: number): void {
	const { at, forward, right } = frame;
	const { foot, tip, height, depth } = POLE;
	for (const [[dx, dz], [ex, ez]] of [
		[
			[1, 1],
			[1, -1],
		],
		[
			[1, -1],
			[-1, -1],
		],
		[
			[-1, -1],
			[-1, 1],
		],
		[
			[-1, 1],
			[1, 1],
		],
	] as const) {
		const [out, side] = [(dx + ex) / 2, (dz + ez) / 2];
		mesh.quad(
			[
				[...at(dx * foot, offset + dz * foot, -depth), 0, -depth],
				[...at(ex * foot, offset + ez * foot, -depth), 2 * foot, -depth],
				[...at(ex * tip, offset + ez * tip, height), 2 * foot, height],
				[...at(dx * tip, offset + dz * tip, height), 0, height],
			],
			[out * forward[0] + side * right[0], 0, out * forward[2] + side * right[2]],
			CONCRETE,
		);
	}
	const { length, half, top } = CROSSARM;
	const ahead = tip + half;
	addColumn(mesh, frame, [ahead - half, ahead + half], [offset - length, offset + length], -2 * half, top);
	// vista da pista, a travessa mostra o lado de baixo
	const under = (x: number, z: number) =>
		[...at(ahead + x * half, offset + z * length, top - 2 * half), x, z] as const;
	mesh.quad([under(-1, -1), under(1, -1), under(1, 1), under(-1, 1)], [0, -1, 0], CONCRETE);
	for (const wire of WIRES) {
		const middle = offset + wire;
		const { half: thin, height: tall } = INSULATOR;
		addColumn(mesh, frame, [ahead - thin, ahead + thin], [middle - thin, middle + thin], -tall, top + tall, STEEL);
	}
}

function addTunnel(
	mesh: MeshBuilder,
	{ path, structures, paved }: StructureSite,
	tunnel: Structure,
	start: number,
	end: number,
	rows: readonly number[],
	shoulder: number,
): void {
	const section = structures.tunnel;
	const arch = archProfile(section);
	mesh.sweep(rows, [...arch].reverse(), CONCRETE, true);
	const walkway: ProfilePoint[] = [
		[paved - WALKWAY.overlap, WALKWAY.height],
		...shifted(BARRIER.slice(0, 4), shoulder - BARRIER_OVERLAP),
		[section.inner + 0.05, 1],
	];
	mesh.sweep(rows, [...walkway].reverse(), CONCRETE);
	mesh.sweep(rows, mirrored(walkway).reverse(), CONCRETE);

	for (let row = Math.ceil(start / SPAN_ROWS) * SPAN_ROWS; row < end; row += SPAN_ROWS) {
		if (row === tunnel.from) continue;
		const frame = frameAt(path, row);
		const { offset, height, length, width } = section.lamp;
		for (const middle of [offset, -offset]) {
			const corner = (ahead: number, out: number) =>
				[...frame.at(ahead * length, middle + out * width, height), ahead, out] as const;
			mesh.quad([corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)], [0, -1, 0], LIGHT);
			addColumn(mesh, frame, [-length, length], [middle - width, middle + width], -0.5, height + 0.5, STEEL);
		}
	}
	// a boca é do trecho da via em que a ponta começa
	if (start === tunnel.from) addPortal(mesh, frameAt(path, start), section, arch, 1);
	if (end === tunnel.to) addPortal(mesh, frameAt(path, end), section, arch, -1);
}

/** Muro de uma boca, com o vão em arco e moldura; `inward` é o sentido da via em que se entra (1 = o dela) */
function addPortal(
	mesh: MeshBuilder,
	{ at, forward, right }: Frame,
	{ inner, roof, portal }: TunnelSection,
	arch: readonly ProfilePoint[],
	inward: 1 | -1,
): void {
	const top = roof + PORTAL.parapet;
	const outward = forward.map((value) => -inward * value) as unknown as readonly [number, number, number];
	const point = (ahead: number, offset: number, height: number) =>
		[...at(inward * ahead, offset, height), offset, height] as const;
	/** Face voltada para fora, entre duas distâncias ao eixo, dadas da direita para a esquerda */
	const face = (ahead: number, a: ProfilePoint, aTop: number, b: ProfilePoint, bTop: number) => {
		const corners = [
			point(ahead, a[0], a[1]),
			point(ahead, b[0], b[1]),
			point(ahead, b[0], bTop),
			point(ahead, a[0], aTop),
		];
		mesh.quad(inward > 0 ? corners.reverse() : corners, outward, CONCRETE);
	};
	face(0, [portal, -PORTAL.foot], top, [inner, -PORTAL.foot], top);
	face(0, [-inner, -PORTAL.foot], top, [-portal, -PORTAL.foot], top);
	for (let i = 1; i < arch.length - 2; i++) face(0, arch[i], top, arch[i + 1], top);

	// alto e lados do muro, vistos de quem passa por cima ou ao lado
	const lid = [
		point(0, portal, top),
		point(0, -portal, top),
		point(PORTAL.depth, -portal, top),
		point(PORTAL.depth, portal, top),
	];
	mesh.quad(inward > 0 ? lid.reverse() : lid, [0, 1, 0], CONCRETE);
	const slab = [
		point(PORTAL.depth, portal, roof),
		point(PORTAL.depth, -portal, roof),
		point(PORTAL_SLAB, -portal, roof),
		point(PORTAL_SLAB, portal, roof),
	];
	mesh.quad(inward > 0 ? slab.reverse() : slab, [0, 1, 0], CONCRETE);
	for (const side of [1, -1] as const) {
		const corners = [
			point(0, side * portal, -PORTAL.foot),
			point(PORTAL.depth, side * portal, -PORTAL.foot),
			point(PORTAL.depth, side * portal, top),
			point(0, side * portal, top),
		];
		const normal = right.map((value) => side * value) as unknown as readonly [number, number, number];
		mesh.quad(side * inward > 0 ? corners : corners.reverse(), normal, CONCRETE);
	}

	// moldura saliente em volta do vão: frente, face de dentro e face de fora
	const scale = (inner + PORTAL.frame) / inner;
	const grown = (i: number): ProfilePoint => {
		const [offset, height] = arch[i];
		const spring = arch[1][1];
		return [offset * scale, height <= spring ? height : spring + (height - spring) * scale];
	};
	for (let i = 0; i < arch.length - 1; i++) {
		const [a, b, c, d] = [arch[i], arch[i + 1], grown(i + 1), grown(i)];
		const front = [a, b, c, d].map(([offset, height]) => point(-PORTAL.relief, offset, height));
		mesh.quad(inward > 0 ? front.reverse() : front, outward, CONCRETE);
		for (const [near, far, sign] of [
			[a, b, -1],
			[d, c, 1],
		] as const) {
			const across = far[0] - near[0];
			const up = far[1] - near[1];
			const length = Math.sqrt(across * across + up * up);
			// da direita para a esquerda por cima, o lado de fora do arco é (subida, −avanço)
			const [out, lift] = [(sign * up) / length, (-sign * across) / length];
			const ring = [
				point(-PORTAL.relief, ...near),
				point(0, ...near),
				point(0, ...far),
				point(-PORTAL.relief, ...far),
			];
			mesh.quad(sign * inward > 0 ? ring : ring.reverse(), [out * right[0], lift, out * right[2]], CONCRETE);
		}
	}
}

/** Lugar e tamanho de uma caixa na seção da via (m): distância ao eixo, altura do alto sobre a pista, e espessuras */
interface BoxSection {
	readonly offset: number;
	readonly top: number;
	readonly height: number;
	readonly width: number;
	/** Acompanha a inclinação lateral da pista */
	readonly banked?: boolean;
}

/** Caixa comprida entre duas linhas da via */
function boxAlong(path: RoadPath, from: number, to: number, section: BoxSection): StructureBox {
	const { offset, top, height, width, banked } = section;
	const [a, b] = [from, to].map((row) => frameAt(path, row).at(0, offset, top - height / 2));
	const run = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
	const flat = Math.sqrt(run[0] * run[0] + run[2] * run[2]);
	const length = Math.sqrt(flat * flat + run[1] * run[1]);
	// gira em torno de y, sobe a rampa e inclina; o rumo nunca passa de 70°, então os cossenos são positivos
	const turn = halfAngle(run[0] / flat, -run[2] / flat);
	const rise = halfAngle(flat / length, run[1] / length);
	const bank = banked ? (path.bank(from) + path.bank(to)) / 2 : 0;
	const level = 1 / Math.sqrt(1 + bank * bank);
	const roll = halfAngle(level, bank * level);
	const [x, y, z, w] = [turn.sin * rise.sin, turn.sin * rise.cos, turn.cos * rise.sin, turn.cos * rise.cos];
	return {
		position: { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, z: (a[2] + b[2]) / 2 },
		rotation: {
			x: x * roll.cos + w * roll.sin,
			y: y * roll.cos + z * roll.sin,
			z: z * roll.cos - y * roll.sin,
			w: w * roll.cos - x * roll.sin,
		},
		// as caixas se encostam com folga: nenhuma quina aparece no meio da curva
		halfExtents: { x: length / 2 + 0.1, y: height / 2, z: width / 2 },
	};
}

/** Seno e cosseno da metade de um ângulo entre −90° e 90° */
function halfAngle(cosine: number, sine: number): { sin: number; cos: number } {
	const cos = Math.sqrt((1 + cosine) / 2);
	return { sin: sine / (2 * cos), cos };
}

/** Corpos da pista, muretas, paredes, pilares, bocas e guarda-corpos */
function buildBoxes(
	site: BuildSite,
	pieces: readonly Piece[],
	rails: readonly RailRun[],
	poles: readonly number[],
	origin: Readonly<{ x: number; z: number }>,
): StructureBox[] {
	const { path, structures, halfWidth, ground } = site;
	const shoulder = halfWidth + SHOULDER_OFFSET;
	const boxes: StructureBox[] = [];
	const along = (start: number, end: number, section: BoxSection) => {
		for (let row = start; row < end; row += SOLID.rows)
			boxes.push(boxAlong(path, row, Math.min(end, row + SOLID.rows), section));
	};
	/** Muro com a face de dentro a `inner` m do eixo */
	const wall = (start: number, end: number, side: 1 | -1, inner: number, top: number) => {
		const offset = side * (inner + SOLID.thickness / 2);
		along(start, end, { offset, top, height: top + SOLID.foot, width: SOLID.thickness });
	};
	/** Bloco em pé numa linha: metades à frente e ao lado, distância ao eixo, e de onde até onde sobe (m) */
	const block = (
		row: number,
		ahead: number,
		offset: number,
		half: readonly [number, number],
		low: number,
		top: number,
	) => {
		const [x, height, z] = frameAt(path, row).at(ahead, offset, 0);
		const cosine = path.axis[4 * row + 3];
		const w = Math.sqrt((1 + cosine) / 2);
		boxes.push({
			position: { x, y: height + (low + top) / 2, z },
			rotation: { x: 0, y: path.axis[4 * row + 2] / (2 * w), z: 0, w },
			halfExtents: { x: half[0], y: (top - low) / 2, z: half[1] },
		});
	};
	for (const [structure, start, end] of pieces) {
		// o terreno não passa logo abaixo da via: aqui ela tem corpo próprio, um pouco abaixo do piso das rodas
		along(start, end, { offset: 0, top: -SOLID.drop, height: 1, width: 2 * shoulder, banked: true });
		const top = structure.kind === "bridge" ? SOLID.bridge : SOLID.tunnel;
		for (const side of [1, -1] as const) wall(start, end, side, shoulder - BARRIER_OVERLAP, top);
		if (structure.kind === "tunnel") {
			const { inner, portal, crown, roof } = structures.tunnel;
			for (const [row, inward, here] of [
				[structure.from, 1, start === structure.from],
				[structure.to, -1, end === structure.to],
			] as const) {
				if (!here) continue;
				for (const side of [1, -1])
					block(
						row,
						(inward * PORTAL.depth) / 2,
						(side * (inner + portal)) / 2,
						[PORTAL.depth / 2, (portal - inner) / 2],
						-PORTAL.foot,
						roof,
					);
				// o alto do muro e a laje, para quem desce o morro por cima da boca
				const middle = inward * 0.5;
				block(row, middle * PORTAL.depth, 0, [PORTAL.depth / 2, portal], crown + 0.1, roof + PORTAL.parapet);
				block(row, middle * PORTAL_SLAB, 0, [PORTAL_SLAB / 2, portal], crown + 0.1, roof);
			}
			continue;
		}
		for (let row = Math.ceil(start / PILLAR_ROWS) * PILLAR_ROWS; row < end; row += PILLAR_ROWS) {
			if (row - structure.from < SPAN_ROWS || structure.to - row < SPAN_ROWS) continue;
			const drop = ground(path.axis[4 * row], path.axis[4 * row + 1]) - path.height(row);
			if (-drop - GIRDER_DEPTH < PILLAR_MIN) continue;
			block(row, 0, 0, [PILLAR_HALF, 0.5 * shoulder], drop - 2, -GIRDER_DEPTH);
		}
	}
	for (const { side, start, end } of rails) wall(start, end, side, shoulder + RAIL_OFFSET, SOLID.rail);
	for (const row of poles) block(row, 0, shoulder + POLE_OFFSET, [POLE.foot, POLE.foot], -POLE.depth, POLE.height);
	for (const { position } of boxes) {
		position.x -= origin.x;
		position.z -= origin.z;
	}
	return boxes;
}
