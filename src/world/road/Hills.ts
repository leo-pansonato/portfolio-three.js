import { cos, sin } from "../../core/math";
import { random } from "../../core/random";
import { BIOMES } from "../../data/biomes/biomes";
import { RoadShape } from "../../data/world/roads";
import BiomeMap, { createBiomeBlend, stage } from "../biomes/BiomeMap";
import { HILL_SYSTEM } from "../randomSystems";
import { ACROSS, SLOT_ROWS } from "./landforms";
import type RoadPath from "./RoadPath";
import { ROW_STEP } from "./RoadPath";

/** Ladeira que sobe e desce, ou um vale se a altura é negativa: atravessa a via, e a via acompanha */
export interface Hill {
	/** Duna: coberta de areia */
	readonly dune: boolean;
	/** Linhas da via em que começa, chega ao alto e acaba */
	readonly from: number;
	readonly crest: number;
	readonly to: number;
	/** Altura do alto sobre o relevo (m) */
	readonly height: number;
	/** O alto no mundo (m) e o sentido da via nele, unitário */
	readonly x: number;
	readonly z: number;
	readonly forwardX: number;
	readonly forwardZ: number;
}

/** Chance de um trecho da via ter ladeira; no deserto, é uma duna */
const CHANCE = 0.6;
const DUNE_CHANCE = 0.65;
/** Das ladeiras, quantas são vales */
const VALLEYS = 0.35;
/** A ladeira cabe no começo do trecho, e a estrutura dele vem depois (linhas) */
const ZONE = [8, 452] as const;
const SEARCH_ROWS = 12;
/** Entre pontos em que a inclinação e a crista são conferidas (linhas) */
const CHECK_ROWS = 4;
/** Parte do limite da via que a ladeira sozinha ocupa: o resto é do perfil que já havia */
const SHARE = { grade: 0.85, radius: 1.15 };
/** Até quanto mais comprida, e mais alta, do que a mais curta possível */
const STRETCH = 0.5;
/** Encostas de uma duna, sobre o comprimento das de uma ladeira comum: barlavento longo, queda curta */
const DUNE_SIDES = [1.2, 1] as const;
/** Mais baixa que isto não vale a pena (m) */
const MIN_HEIGHT = 6;
/** Numa curva, o chão sobe em linha reta e a via não: até quanto os dois podem se desencontrar (m) */
const MAX_DRIFT = 45;

/** Ladeiras, vales e dunas no caminho de uma via sem fim, uma vez ou outra. Dependem só da semente. */
export default class Hills {
	/** Por trecho da via; o primeiro, o da largada, não tem */
	private readonly slots: (Hill | null)[] = [null];
	private readonly blend = createBiomeBlend();

	constructor(
		private readonly seed: number,
		private readonly path: RoadPath,
		private readonly shape: RoadShape,
		private readonly biomes: BiomeMap,
	) {}

	/** Quanto a via sobe a mais numa linha, inteira ou não (m) */
	height(row: number): number {
		const hill = this.slot(Math.max(0, Math.floor(row / SLOT_ROWS)));
		if (!hill || row <= hill.from || row >= hill.to) return 0;
		return (
			hill.height * rise((row - hill.crest) / (row < hill.crest ? hill.crest - hill.from : hill.to - hill.crest))
		);
	}

	/** A ladeira de um trecho da via; null se não há */
	slot(index: number): Hill | null {
		while (this.slots.length <= index) this.slots.push(this.create(this.slots.length));
		return this.slots[index];
	}

	private create(index: number): Hill | null {
		const { path, shape } = this;
		const draw = (n: number) => random(this.seed, HILL_SYSTEM, index, 0, n);
		const first = index * SLOT_ROWS;
		path.extendProfile(first + SLOT_ROWS);
		const dune = ZONE.every((row) => this.sandy(path.axis[4 * (first + row)]));
		if (draw(0) >= (dune ? DUNE_CHANCE : CHANCE)) return null;

		// meia onda de cosseno: a inclinação e o raio máximos decidem o comprimento e a altura
		const grade = SHARE.grade * shape.steep.maxGrade;
		const run = Math.PI * grade * SHARE.radius * shape.steep.minVerticalRadius * (1 + STRETCH * draw(1));
		const [up, down] = (dune ? DUNE_SIDES : [1, 1]).map((side) => Math.round((side * run) / ROW_STEP));
		const sign = !dune && draw(2) < VALLEYS ? -1 : 1;
		const full = (sign * 2 * grade * Math.min(up, down) * ROW_STEP) / Math.PI;

		let best: Hill | null = null;
		for (let crest = first + ZONE[0] + up; crest + down <= first + ZONE[1]; crest += SEARCH_ROWS) {
			const [x, z, rightX, rightZ] = path.axis.subarray(4 * crest, 4 * crest + 4);
			const place = {
				dune,
				from: crest - up,
				crest,
				to: crest + down,
				x,
				z,
				forwardX: rightZ,
				forwardZ: -rightX,
			};
			const height = this.fit({ ...place, height: full });
			if (Math.abs(height) >= Math.max(MIN_HEIGHT, 1.05 * Math.abs(best?.height ?? 0)))
				best = { ...place, height };
		}
		return best;
	}

	/** Se em `x` (m) predomina uma paisagem com dunas */
	private sandy(x: number): boolean {
		const { from, to, t } = this.biomes.at(x, this.blend);
		return BIOMES[t < 0.5 ? from : to].dunes > 0;
	}

	/** A maior altura, até a pedida, que respeita os limites da via neste lugar (m) */
	private fit(hill: Hill): number {
		const { path, shape } = this;
		const { maxGrade, minVerticalRadius } = shape.steep;
		let share = 1;
		for (let row = hill.from; row <= hill.to; row += CHECK_ROWS) {
			const side = row < hill.crest ? hill.crest - hill.from : hill.to - hill.crest;
			const angle = (Math.PI * (row - hill.crest)) / side;
			const turn = Math.PI / (side * ROW_STEP);
			const slope = -0.5 * hill.height * turn * sin(angle);
			const bend = -0.5 * hill.height * turn * turn * cos(angle);
			const [before, here, after] = [
				path.profile(Math.max(0, row - 1)),
				path.profile(row),
				path.profile(row + 1),
			];
			const oldSlope = (after - before) / (2 * ROW_STEP);
			const oldBend = (after - 2 * here + before) / (ROW_STEP * ROW_STEP);
			share = Math.min(share, room(oldSlope, slope, maxGrade), room(oldBend, bend, 1 / minVerticalRadius));

			const dx = path.axis[4 * row] - hill.x;
			const dz = path.axis[4 * row + 1] - hill.z;
			const drift = Math.abs(dx * hill.forwardX + dz * hill.forwardZ - (row - hill.crest) * ROW_STEP);
			const aside = Math.abs(dz * hill.forwardX - dx * hill.forwardZ);
			if (drift > MAX_DRIFT || aside > ACROSS[0]) return 0;
		}
		return share * hill.height;
	}
}

/** Quanto de `added` ainda cabe sobre `old` sem passar de `limit`, para qualquer lado (0–1) */
function room(old: number, added: number, limit: number): number {
	if (added === 0) return 1;
	return Math.max(0, Math.min(1, (limit - Math.sign(added) * old) / Math.abs(added)));
}

/** Meia onda de cosseno: 1 no alto, 0 a uma encosta dele */
function rise(at: number): number {
	return 0.5 + 0.5 * cos(Math.PI * at);
}

/** Quanto uma ladeira levanta o chão num ponto do mundo (m) */
export function hillAt(hill: Hill, x: number, z: number): number {
	const dx = x - hill.x;
	const dz = z - hill.z;
	const along = (dx * hill.forwardX + dz * hill.forwardZ) / ROW_STEP;
	const at = along / (along < 0 ? hill.crest - hill.from : hill.to - hill.crest);
	if (Math.abs(at) >= 1) return 0;
	const across = Math.abs(dz * hill.forwardX - dx * hill.forwardZ);
	if (across >= ACROSS[1]) return 0;
	return hill.height * rise(at) * (1 - stage(across, ACROSS[0], ACROSS[1]));
}
