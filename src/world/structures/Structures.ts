import { random, randomInteger } from "../../core/random";
import { stage } from "../biomes/BiomeMap";
import { STRUCTURE_SYSTEM } from "../randomSystems";
import { Hill, hillAt } from "../road/Hills";
import { ACROSS, SLOT_ROWS } from "../road/landforms";
import RoadPath, { ROW_STEP } from "../road/RoadPath";
import { SHOULDER_OFFSET } from "../road/RoadStrip";
import type Relief from "../terrain/Relief";

export type StructureKind = "bridge" | "tunnel";

/** Ponte sobre um vale ou túnel sob um morro; o vale e o morro atravessam a via e só existem em volta dela */
export interface Structure {
	readonly kind: StructureKind;
	/** Primeira e última linha da via; múltiplos de `SPAN_ROWS` */
	readonly from: number;
	readonly to: number;
	/** Centro no mundo (m) e sentido da via nele, unitário */
	readonly x: number;
	readonly z: number;
	readonly forwardX: number;
	readonly forwardZ: number;
	/** Altura do fundo do vale ou do alto do morro (m) */
	readonly level: number;
	/** Do centro, ao longo da via: até onde vai o fundo ou o alto, e em quanto ele volta ao relevo (m) */
	readonly flat: number;
	readonly ramp: number;
}

/** Medidas da seção de um túnel, do eixo para fora (m); a altura é sobre a pista */
export interface TunnelSection {
	/** Meia-largura por dentro das paredes */
	readonly inner: number;
	/** Onde a parede vira arco, e o alto do arco */
	readonly spring: number;
	readonly crown: number;
	/** Terreno logo acima do teto */
	readonly roof: number;
	/** Meia-largura do muro das bocas: cobre o vão aberto no terreno, que passa até 5 m do interior */
	readonly portal: number;
	/** Lâmpadas, em duas linhas no teto: distância ao eixo, altura, e metades do comprimento e da largura */
	readonly lamp: {
		readonly offset: number;
		readonly height: number;
		readonly length: number;
		readonly width: number;
	};
}

/** O que muda o relevo em volta da via num pedaço do mundo */
export interface Landforms {
	readonly hills: readonly Hill[];
	readonly structures: readonly Structure[];
}

/** As estruturas começam e acabam em múltiplos disto (linhas): os vãos e as lâmpadas caem inteiros nelas */
export const SPAN_ROWS = 8;
/** Entre uma lâmpada do túnel e a seguinte (m); há lâmpada onde a posição ao longo da via é múltipla disto */
export const LAMP_SPACING = SPAN_ROWS * ROW_STEP;
/** O centro fica longe das divisas do trecho, e cada metade não passa disto (linhas) */
const SLOT_MARGIN = 176;
const MAX_HALF_ROWS = 160;
const SEARCH_ROWS = 16;
/** Até onde uma estrutura ou uma ladeira muda o relevo, em x (m) */
const REACH = 1100;
/** Profundidade do vale e altura do morro acima do teto: o mínimo e o que o sorteio soma (m) */
const DEPTH = [15, 11] as const;
const COVER = [15, 14] as const;
const VALLEY_FLAT = [14, 40] as const;
const HILL_FLAT = [35, 70] as const;
/** Comprimento da encosta para cada metro de altura */
const HILLSIDE = 2.1;
/** A ponte começa onde o chão já está tão abaixo da pista; o túnel, onde há tanta terra sobre o teto (m) */
const BRIDGE_GAP = 2.5;
const TUNNEL_COVER = 1.5;
/** Claridade que entra pela boca: começa a faltar e já acabou (m) */
const DAYLIGHT = [1, 34] as const;

export function tunnelSection(halfWidth: number): TunnelSection {
	const inner = halfWidth + SHOULDER_OFFSET + 1;
	const crown = 4.4 + 0.34 * inner;
	const spring = 2.8;
	const offset = 0.5 * inner;
	// no arco, um pouco abaixo do concreto
	const height = spring + (crown - spring) * Math.sqrt(0.75) - 0.14;
	const lamp = { offset, height, length: 0.9, width: 0.16 };
	return { inner, spring, crown, roof: crown + 1.2, portal: inner + 5.05, lamp };
}

/**
 * Pontes e túneis de uma via sem fim. Cada trecho dela sorteia o seu e o põe onde o traçado já passa mais alto (ponte)
 * ou mais fundo (túnel) em relação ao relevo; o vale e o morro completam o que falta. Depende só da semente.
 */
export default class Structures {
	readonly tunnel: TunnelSection;
	/** Por trecho da via; o primeiro, o da largada, não tem */
	private readonly slots: (Structure | null)[] = [null];
	/** Que trechos têm ponte: os pares ou os ímpares */
	private readonly parity: number;

	constructor(
		private readonly seed: number,
		private readonly path: RoadPath,
		private readonly relief: Relief,
		halfWidth: number,
	) {
		this.tunnel = tunnelSection(halfWidth);
		this.parity = randomInteger(seed, STRUCTURE_SYSTEM, 0, 0, 0) & 1;
	}

	/** A estrutura sobre uma linha da via, com as pontas; null se não há */
	at(row: number): Structure | null {
		const found = this.slot(Math.max(0, Math.floor(row / SLOT_ROWS)));
		return found && row >= found.from && row <= found.to ? found : null;
	}

	/** A primeira que começa depois de uma linha da via */
	next(kind: StructureKind, row: number): Structure {
		for (let index = Math.max(0, Math.floor(row / SLOT_ROWS)); ; index++) {
			const found = this.slot(index);
			if (found?.kind === kind && found.from > row) return found;
		}
	}

	/** O túnel mais próximo de uma linha da via, se há um até `rows` linhas dela; sem alocar */
	tunnelAround(row: number, rows: number): Structure | null {
		const index = Math.max(0, Math.floor(row / SLOT_ROWS));
		let nearest: Structure | null = null;
		let distance = rows;
		for (let i = Math.max(0, index - 1); i <= index + 1; i++) {
			const found = this.slot(i);
			if (found?.kind !== "tunnel") continue;
			const away = Math.max(found.from - row, row - found.to, 0);
			if (away > distance) continue;
			distance = away;
			nearest = found;
		}
		return nearest;
	}

	/** As que podem mudar o relevo entre `minX` e `maxX` (m) */
	near(minX: number, maxX: number): Landforms {
		const { path } = this;
		path.extendTo(maxX + REACH);
		const from = Math.floor(path.rowAt(minX - REACH) / SLOT_ROWS);
		const to = Math.floor(path.rowAt(maxX + REACH) / SLOT_ROWS);
		const found = { hills: [] as Hill[], structures: [] as Structure[] };
		for (let index = from; index <= to; index++) {
			const structure = this.slot(index);
			if (structure) found.structures.push(structure);
			const hill = path.hills.slot(index);
			if (hill) found.hills.push(hill);
		}
		return found;
	}

	/** Relevo natural em (x, z) com as ladeiras, os vales e os morros de `near` */
	height(x: number, z: number, near: Landforms): number {
		let height = this.relief.height(x, z);
		for (const hill of near.hills) height += hillAt(hill, x, z);
		for (const structure of near.structures) height = reshape(structure, x, z, height);
		return height;
	}

	/** Quanto falta de luz do dia na via numa linha (0 = céu aberto, 1 = só as lâmpadas do túnel) */
	shelter(row: number): number {
		const structure = this.at(row);
		if (structure?.kind !== "tunnel") return 0;
		return stage(Math.min(row - structure.from, structure.to - row) * ROW_STEP, DAYLIGHT[0], DAYLIGHT[1]);
	}

	private slot(index: number): Structure | null {
		while (this.slots.length <= index) this.slots.push(this.create(this.slots.length));
		return this.slots[index];
	}

	private create(index: number): Structure {
		const { path, relief, tunnel } = this;
		const draw = (n: number) => random(this.seed, STRUCTURE_SYSTEM, index, 0, n);
		const kind: StructureKind = (index & 1) === this.parity ? "bridge" : "tunnel";
		const side = kind === "bridge" ? 1 : -1;
		const first = index * SLOT_ROWS;
		path.extendRows(first + SLOT_ROWS + 1);
		const { axis } = path;

		let center = 0;
		let best = -Infinity;
		const hill = path.hills.slot(index);
		for (
			let row = Math.max(first, hill?.to ?? 0) + SLOT_MARGIN;
			row <= first + SLOT_ROWS - SLOT_MARGIN;
			row += SEARCH_ROWS
		) {
			const above = path.height(row) - relief.height(axis[4 * row], axis[4 * row + 1]);
			// prefere reta, e sorteia entre lugares parecidos
			const score = side * above - 60 * Math.abs(path.bank(row)) + 4 * draw(row);
			if (score <= best) continue;
			best = score;
			center = row;
		}

		const road = path.height(center);
		const [x, z, rightX, rightZ] = axis.subarray(4 * center, 4 * center + 4);
		const change = kind === "bridge" ? -DEPTH[0] - DEPTH[1] * draw(1) : tunnel.roof + COVER[0] + COVER[1] * draw(1);
		const [flat, extraFlat] = kind === "bridge" ? VALLEY_FLAT : HILL_FLAT;
		const shape = {
			kind,
			x,
			z,
			forwardX: rightZ,
			forwardZ: -rightX,
			level: road + change,
			flat: flat + extraFlat * draw(2),
			ramp: Math.abs(change) * HILLSIDE,
		};
		const from = this.reach(shape, center, -1);
		return { ...shape, from, to: this.reach(shape, center, 1) };
	}

	/** Anda do centro até o vão em que o chão já alcançou a pista ou em que já não cobre o teto */
	private reach(shape: Omit<Structure, "from" | "to">, center: number, direction: 1 | -1): number {
		const { path, relief, tunnel } = this;
		const { axis } = path;
		const middle = Math.round(center / SPAN_ROWS) * SPAN_ROWS;
		let row = middle + direction * SPAN_ROWS;
		const last = middle + direction * MAX_HALF_ROWS;
		const gap = (at: number, offset: number) => {
			const x = axis[4 * at] + offset * axis[4 * at + 2];
			const z = axis[4 * at + 1] + offset * axis[4 * at + 3];
			return reshape(shape, x, z, relief.height(x, z)) - path.height(at);
		};
		const covered = (at: number) =>
			Math.min(gap(at, -tunnel.portal), gap(at, 0), gap(at, tunnel.portal)) >= tunnel.roof + TUNNEL_COVER;
		if (shape.kind === "bridge") while (row !== last && gap(row, 0) < -BRIDGE_GAP) row += direction * SPAN_ROWS;
		else while (row !== last && covered(row + direction * SPAN_ROWS)) row += direction * SPAN_ROWS;
		return row;
	}
}

/** Abre o vale ou ergue o morro de uma estrutura num ponto do relevo */
function reshape(shape: Omit<Structure, "from" | "to">, x: number, z: number, height: number): number {
	const { kind, forwardX, forwardZ, level, flat, ramp } = shape;
	if (kind === "bridge" ? height <= level : height >= level) return height;
	const dx = x - shape.x;
	const dz = z - shape.z;
	const along = Math.abs(dx * forwardX + dz * forwardZ);
	if (along >= flat + ramp) return height;
	const across = Math.abs(dz * forwardX - dx * forwardZ);
	if (across >= ACROSS[1]) return height;
	const weight = (1 - stage(along, flat, flat + ramp)) * (1 - stage(across, ACROSS[0], ACROSS[1]));
	return height + weight * (level - height);
}
