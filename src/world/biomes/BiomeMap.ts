import { random } from "../../core/random";
import { BIOME_IDS, BiomeId, LandscapeId } from "../../data/biomes/biomes";
import { BIOME_SYSTEM } from "../randomSystems";

/** Distância em que uma paisagem vira a outra (m) */
export const TRANSITION = 2500;
/** Comprimento de cada paisagem da jornada, de meio a meio de transição (m): a primeira é curta, para a viagem logo mudar */
const FIRST_LEG = [3200, 4600] as const;
const LEG = [6000, 12000] as const;

/** Paisagem de um lugar: a de trás, a da frente e quanto já virou a da frente (0–1) */
export interface BiomeBlend {
	from: BiomeId;
	to: BiomeId;
	t: number;
}

export function createBiomeBlend(): BiomeBlend {
	return { from: "campo", to: "campo", t: 0 };
}

/** Parte da transição que cabe a um sistema: 0 até `start` dela, 1 a partir de `end`, suave entre os dois */
export function stage(t: number, start: number, end: number): number {
	const x = Math.max(0, Math.min(1, (t - start) / (end - start)));
	return x * x * (3 - 2 * x);
}

/**
 * Onde fica cada paisagem. A estrada avança sempre para +X, então as divisas são em x: qualquer ponto sabe a sua sem
 * consultar a via. Depende só da semente e da escolha de paisagem.
 */
export default class BiomeMap {
	/** Meio de cada transição (m), crescente, e a paisagem depois dela; `biomes[0]` vale antes da primeira */
	private readonly borders: number[] = [];
	private readonly biomes: BiomeId[];
	private readonly fixed: boolean;

	constructor(
		private readonly seed: number,
		landscape: LandscapeId,
	) {
		this.fixed = landscape !== "jornada";
		const first = BIOME_IDS[Math.floor(random(seed, BIOME_SYSTEM, 0, 0, 0) * BIOME_IDS.length)];
		this.biomes = [landscape === "jornada" ? first : landscape];
	}

	/** Paisagem em `x` (m) */
	at(x: number, out: BiomeBlend): BiomeBlend {
		if (this.fixed) {
			out.from = out.to = this.biomes[0];
			out.t = 0;
			return out;
		}
		this.extend(x);
		let leg = 0;
		while (this.borders[leg] + TRANSITION / 2 <= x) leg++;
		out.from = this.biomes[leg];
		out.to = this.biomes[leg + 1];
		out.t = Math.max(0, (x - this.borders[leg]) / TRANSITION + 0.5);
		if (out.t === 0) out.to = out.from;
		return out;
	}

	/**
	 * Transição mais próxima de `x`: as duas paisagens e o meio dela (m). São todas mais longe uma da outra do que o
	 * terreno alcança: esta basta para ele, não para as serras do horizonte.
	 */
	nearest(x: number): Readonly<{ from: BiomeId; to: BiomeId; middle: number }> {
		const { borders, biomes } = this;
		if (this.fixed) return { from: biomes[0], to: biomes[0], middle: Infinity };
		this.extend(x);
		let leg = 0;
		while (leg + 1 < borders.length && borders[leg + 1] - x < x - borders[leg]) leg++;
		return { from: biomes[leg], to: biomes[leg + 1], middle: borders[leg] };
	}

	private extend(x: number): void {
		const { borders, biomes, seed } = this;
		while (borders.length === 0 || borders[borders.length - 1] - TRANSITION / 2 <= x) {
			const leg = borders.length;
			const [min, max] = leg === 0 ? FIRST_LEG : LEG;
			borders.push((borders[leg - 1] ?? 0) + min + (max - min) * random(seed, BIOME_SYSTEM, leg, 0, 1));
			const others = BIOME_IDS.filter((id) => id !== biomes[leg]);
			biomes.push(others[Math.floor(random(seed, BIOME_SYSTEM, leg, 0, 2) * others.length)]);
		}
	}
}
