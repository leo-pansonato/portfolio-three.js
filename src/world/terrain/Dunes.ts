import { BIOMES } from "../../data/biomes/biomes";
import BiomeMap, { createBiomeBlend, stage } from "../biomes/BiomeMap";
import { DUNE_SYSTEM } from "../randomSystems";
import GradientNoise from "./GradientNoise";

/** De onde o vento sopra: sentido em que as dunas andam (x, z), unitário */
const WIND = { x: 0.8, z: 0.6 };
/** Distância entre uma crista e a seguinte (m) */
const SPACING = 260;
/** Parte dela que é a encosta de barlavento, longa e suave; o resto é a face em que a areia escorrega */
const WINDWARD = 0.78;
/** Quanto as cristas serpenteiam (m) */
const MEANDER = 260;

/**
 * Campos de dunas transversais, como as que um vento constante forma: cristas sinuosas, barlavento de uns 6° a 10° e
 * face de avalanche perto do repouso da areia (até 32°). Cada crista muda de altura ao longo dela e some fora do campo.
 */
export default class Dunes {
	private readonly fields: GradientNoise;
	private readonly meander: GradientNoise;
	private readonly crests: GradientNoise;
	private readonly blend = createBiomeBlend();

	constructor(
		seed: number,
		private readonly biomes: BiomeMap,
	) {
		this.fields = new GradientNoise(seed, DUNE_SYSTEM, 0, 1500);
		this.meander = new GradientNoise(seed, DUNE_SYSTEM, 1, 640);
		this.crests = new GradientNoise(seed, DUNE_SYSTEM, 2, 380);
	}

	/** Altura da areia sobre o relevo (m) num ponto do mundo (m) */
	height(x: number, z: number): number {
		const { from, to, t } = this.biomes.at(x, this.blend);
		const before: number = BIOMES[from].dunes;
		const tallest = before + stage(t, 0.2, 0.9) * (BIOMES[to].dunes - before);
		if (tallest === 0) return 0;
		const field = stage(this.fields.at(x, z), -0.16, 0.1);
		if (field === 0) return 0;
		const along = (x * WIND.x + z * WIND.z + MEANDER * this.meander.at(x, z)) / SPACING;
		const dune = Math.floor(along);
		const at = along - dune;
		const crest = 0.68 + 0.64 * this.crests.at(z * WIND.x - x * WIND.z, 997 * dune);
		return tallest * field * Math.max(0.2, Math.min(1, crest)) * profile(at);
	}
}

/** Corte de uma duna ao longo do vento, de 0 a 1: sobe até a crista, quase viva, e cai */
function profile(at: number): number {
	if (at < WINDWARD) {
		const up = at / WINDWARD;
		return up * up * (2.2 - 1.2 * up);
	}
	const down = (at - WINDWARD) / (1 - WINDWARD);
	return (1 - down) * (1 - down) * (1 + 0.5 * down);
}
