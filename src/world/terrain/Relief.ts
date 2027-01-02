import { BIOMES } from "../../data/biomes/biomes";
import BiomeMap, { createBiomeBlend, stage } from "../biomes/BiomeMap";
import { RELIEF_SYSTEM } from "../randomSystems";
import GradientNoise, { fade } from "./GradientNoise";

/** Escalas do relevo: distância entre pontos sorteados e altura (m). Serras, morros e ondulação */
const OCTAVES = [
	{ spacing: 8192, height: 260 },
	{ spacing: 2048, height: 120 },
	{ spacing: 512, height: 24 },
];
/** Planície em volta da largada: plana até o primeiro raio, relevo inteiro a partir do segundo (m) */
const PLAIN = [250, 1400] as const;

/** Altura natural do terreno, antes da estrada: ruído de gradiente em poucas escalas, mais forte ou mais fraco em cada paisagem */
export default class Relief {
	private readonly noises: readonly GradientNoise[];

	private readonly blend = createBiomeBlend();

	constructor(
		seed: number,
		readonly biomes = new BiomeMap(seed, "campo"),
	) {
		this.noises = OCTAVES.map(({ spacing }, octave) => new GradientNoise(seed, RELIEF_SYSTEM, octave, spacing));
	}

	/** Altura (m) num ponto do mundo (m) */
	height(x: number, z: number): number {
		const distance = Math.sqrt(x * x + z * z);
		if (distance <= PLAIN[0]) return 0;
		const { from, to, t } = this.biomes.at(x, this.blend);
		const turned = stage(t, 0, 1);
		let sum = 0;
		for (let octave = 0; octave < OCTAVES.length; octave++) {
			const before = BIOMES[from].relief[octave];
			const factor = before + turned * (BIOMES[to].relief[octave] - before);
			sum += factor * OCTAVES[octave].height * this.noises[octave].at(x, z);
		}
		return distance >= PLAIN[1] ? sum : sum * fade((distance - PLAIN[0]) / (PLAIN[1] - PLAIN[0]));
	}
}
