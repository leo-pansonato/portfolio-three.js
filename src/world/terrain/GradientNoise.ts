import { random } from "../../core/random";

/** Suaviza de 0 a 1 com as duas primeiras derivadas nulas nas pontas */
export function fade(t: number): number {
	return t * t * t * (t * (t * 6 - 15) + 10);
}

/** Ruído de gradiente em duas dimensões, suave, em volta de zero (quase sempre entre −0,6 e 0,6) */
export default class GradientNoise {
	/** Quadrado consultado por último: vizinhos quase sempre caem no mesmo */
	private i = NaN;
	private j = NaN;
	/** Inclinação (x, z) sorteada em cada canto dele */
	private readonly gradients = new Float64Array(8);

	/**
	 * @param channel qual ruído do sistema
	 * @param spacing distância entre pontos sorteados (m)
	 */
	constructor(
		private readonly seed: number,
		private readonly system: number,
		private readonly channel: number,
		private readonly spacing: number,
	) {}

	at(worldX: number, worldZ: number): number {
		const x = worldX / this.spacing;
		const z = worldZ / this.spacing;
		const i = Math.floor(x);
		const j = Math.floor(z);
		if (this.i !== i || this.j !== j) this.load(i, j);
		const g = this.gradients;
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

	private load(i: number, j: number): void {
		this.i = i;
		this.j = j;
		for (let corner = 0; corner < 4; corner++) {
			for (let axis = 0; axis < 2; axis++) {
				const sample = random(
					this.seed,
					this.system,
					i + (corner & 1),
					j + (corner >> 1),
					2 * this.channel + axis,
				);
				this.gradients[2 * corner + axis] = 2 * sample - 1;
			}
		}
	}
}
