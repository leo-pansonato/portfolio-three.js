import { BIOMES } from "../../data/biomes/biomes";
import BiomeMap, { createBiomeBlend, stage } from "../biomes/BiomeMap";
import { MOUNTAIN_SYSTEM } from "../randomSystems";
import RoadPath, { PATH_START_X, ROW_STEP } from "../road/RoadPath";
import GradientNoise from "./GradientNoise";

/** As serras começam a esta distância da via e são inteiras nesta outra (m): a estrada passa sempre pelo vale */
const FOOTHILLS = [900, 2500] as const;
/** Cristas: distância entre pontos sorteados (m) e quanto cada escala pesa; as menores só recortam as maiores */
const RIDGES = [
	{ spacing: 3600, weight: 0.62 },
	{ spacing: 1500, weight: 0.27 },
	{ spacing: 620, weight: 0.11 },
];
/** Entre pontos da via em que a distância é medida (linhas) */
const ROAD_ROWS = 64;

/**
 * Serras no horizonte, longe demais para chegar perto: só existem para serem vistas. Ficam num lugar do mundo, então
 * passam devagar ao lado do carro, e a estrada corre sempre no vale entre elas.
 */
export default class Mountains {
	private readonly massifs: GradientNoise;
	private readonly ridges: readonly GradientNoise[];
	private readonly blend = createBiomeBlend();

	constructor(
		seed: number,
		private readonly path: RoadPath,
		private readonly biomes: BiomeMap,
	) {
		this.massifs = new GradientNoise(seed, MOUNTAIN_SYSTEM, 0, 5200);
		this.ridges = RIDGES.map(({ spacing }, i) => new GradientNoise(seed, MOUNTAIN_SYSTEM, i + 1, spacing));
	}

	/** Altura da serra sobre o relevo (m) num ponto do mundo (m) */
	height(x: number, z: number): number {
		const near = stage(this.roadDistance(x, z), FOOTHILLS[0], FOOTHILLS[1]);
		if (near === 0) return 0;
		const { from, to, t } = this.biomes.at(x, this.blend);
		const tallest = BIOMES[from].mountains + stage(t, 0, 1) * (BIOMES[to].mountains - BIOMES[from].mountains);
		let sum = 0;
		let above = 1;
		for (let i = 0; i < RIDGES.length; i++) {
			const sharp = Math.max(0, 1 - 2.2 * Math.abs(this.ridges[i].at(x, z)));
			above *= sharp;
			sum += RIDGES[i].weight * (i === 0 ? sharp * sharp : above);
		}
		return tallest * near * (0.6 + 0.4 * stage(this.massifs.at(x, z), -0.25, 0.25)) * sum;
	}

	/** Distância até a via (m), sem contar mais longe do que `FOOTHILLS` */
	private roadDistance(x: number, z: number): number {
		const { path } = this;
		const reach = FOOTHILLS[1];
		path.extendTo(x + reach + ROAD_ROWS * ROW_STEP);
		const { axis } = path;
		// atrás da largada, a via seguiria reta
		let best = x < PATH_START_X ? Math.abs(z - axis[1]) : reach;
		best *= best;
		const last = path.rowAt(x + reach);
		for (let row = Math.floor(path.rowAt(x - reach) / ROAD_ROWS) * ROAD_ROWS; row <= last; row += ROAD_ROWS) {
			const dx = x - axis[4 * row];
			const dz = z - axis[4 * row + 1];
			best = Math.min(best, dx * dx + dz * dz);
		}
		return Math.sqrt(best);
	}
}
