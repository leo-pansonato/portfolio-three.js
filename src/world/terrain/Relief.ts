import { BIOMES } from "../../data/biomes/biomes";
import BiomeMap, { createBiomeBlend, stage } from "../biomes/BiomeMap";
import { random } from "../../core/random";
import { RELIEF_SYSTEM } from "../randomSystems";

/** Escalas do relevo: distância entre pontos sorteados e altura (m). Serras, morros e ondulação */
const OCTAVES = [
	{ spacing: 8192, height: 260 },
	{ spacing: 2048, height: 120 },
	{ spacing: 512, height: 24 },
];
/** Planície em volta da largada: plana até o primeiro raio, relevo inteiro a partir do segundo (m) */
const PLAIN = [250, 1400] as const;

/** Suaviza de 0 a 1 com as duas primeiras derivadas nulas nas pontas */
function fade(t: number): number {
	return t * t * t * (t * (t * 6 - 15) + 10);
}

/** Quadrado do ruído consultado por último numa escala: vizinhos quase sempre caem no mesmo */
interface LatticeCell {
	i: number;
	j: number;
	/** Inclinação (x, z) sorteada em cada canto */
	readonly gradients: Float64Array;
}

/** Altura natural do terreno, antes da estrada: ruído de gradiente em poucas escalas, mais forte ou mais fraco em cada paisagem */
export default class Relief {
	private readonly cells: LatticeCell[] = OCTAVES.map(() => ({ i: NaN, j: NaN, gradients: new Float64Array(8) }));

	private readonly blend = createBiomeBlend();

	constructor(
		private readonly seed: number,
		private readonly biomes = new BiomeMap(seed, "campo"),
	) {}

	/** Altura (m) num ponto do mundo (m) */
	height(x: number, z: number): number {
		const distance = Math.sqrt(x * x + z * z);
		if (distance <= PLAIN[0]) return 0;
		const { from, to, t } = this.biomes.at(x, this.blend);
		const turned = stage(t, 0, 1);
		let sum = 0;
		for (let octave = 0; octave < OCTAVES.length; octave++) {
			const { spacing, height } = OCTAVES[octave];
			const before = BIOMES[from].relief[octave];
			const factor = before + turned * (BIOMES[to].relief[octave] - before);
			sum += factor * height * this.noise(octave, x / spacing, z / spacing);
		}
		return distance >= PLAIN[1] ? sum : sum * fade((distance - PLAIN[0]) / (PLAIN[1] - PLAIN[0]));
	}

	private noise(octave: number, x: number, z: number): number {
		const i = Math.floor(x);
		const j = Math.floor(z);
		const cell = this.cells[octave];
		if (cell.i !== i || cell.j !== j) this.load(cell, octave, i, j);
		const g = cell.gradients;
		const u = x - i;
		const v = z - j;
		const near = g[0] * u + g[1] * v;
		const nearX = g[2] * (u - 1) + g[3] * v;
		const far = g[4] * u + g[5] * (v - 1);
		const farX = g[6] * (u - 1) + g[7] * (v - 1);
		const across = fade(u);
		const top = near + across * (nearX - near);
		return top + fade(v) * (far + across * (farX - far) - top);
	}

	private load(cell: LatticeCell, octave: number, i: number, j: number): void {
		cell.i = i;
		cell.j = j;
		for (let corner = 0; corner < 4; corner++) {
			for (let axis = 0; axis < 2; axis++) {
				const sample = random(this.seed, RELIEF_SYSTEM, i + (corner & 1), j + (corner >> 1), 2 * octave + axis);
				cell.gradients[2 * corner + axis] = 2 * sample - 1;
			}
		}
	}
}
