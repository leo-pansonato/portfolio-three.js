/** Lados da boca de um túnel, em `TerrainGrid.mouth` */
export enum Mouth {
	FLOOR = 1,
	ROOF = 2,
}

/**
 * Alturas de um quadrado do terreno em grade regular. Cada quadrado da grade são dois triângulos com a diagonal de
 * (x + 1, z) a (x, z + 1): a mesma forma no desenho, na consulta das rodas e no colisor do Rapier.
 */
export default class TerrainGrid {
	/** Alturas (m), com z variando primeiro: `heights[iz + ix * (quads + 1)]` */
	readonly heights: Float32Array;
	/** Normais (x, y, z), na mesma ordem */
	readonly normals: Float32Array;
	/** Pontos por baixo da estrada: um triângulo só com eles não precisa ser desenhado */
	readonly covered: Uint8Array;
	/** Quanto cada ponto é areia solta de duna (0–255); null onde não há */
	sand: Uint8Array | null = null;
	/** Perto da boca de um túnel: o ponto é do chão da via ou do morro sobre ela. null onde não há boca */
	mouth: Uint8Array | null = null;

	/**
	 * @param x canto de menor x e z no mundo (m)
	 * @param step distância entre pontos (m)
	 * @param quads quadrados por lado
	 */
	constructor(
		readonly x: number,
		readonly z: number,
		readonly step: number,
		readonly quads: number,
	) {
		const points = (quads + 1) * (quads + 1);
		this.heights = new Float32Array(points);
		this.normals = new Float32Array(points * 3);
		this.covered = new Uint8Array(points);
	}

	/** O quadrado (ix, iz) da grade é o vão da boca de um túnel: nem se vê nem segura nada */
	isOpening(ix: number, iz: number): boolean {
		if (!this.mouth) return false;
		const corner = iz + ix * (this.quads + 1);
		const line = this.quads + 1;
		const seen =
			this.mouth[corner] | this.mouth[corner + 1] | this.mouth[corner + line] | this.mouth[corner + line + 1];
		return seen === (Mouth.FLOOR | Mouth.ROOF);
	}

	/** Areia (0–1) no ponto da grade mais próximo de um ponto do mundo dentro do quadrado */
	sandAt(x: number, z: number): number {
		if (!this.sand) return 0;
		const ix = Math.round((x - this.x) / this.step);
		const iz = Math.round((z - this.z) / this.step);
		return this.sand[iz + ix * (this.quads + 1)] / 255;
	}

	/** Altura (m) num ponto do mundo dentro do quadrado, NaN no vão de um túnel; escreve a inclinação (m por m, em x e z) em `slope` */
	height(x: number, z: number, slope: { x: number; z: number }): number {
		const { heights, quads, step } = this;
		const u = (x - this.x) / step;
		const v = (z - this.z) / step;
		const ix = Math.min(quads - 1, Math.floor(u));
		const iz = Math.min(quads - 1, Math.floor(v));
		if (this.isOpening(ix, iz)) return NaN;
		const near = iz + ix * (quads + 1);
		const corner = heights[near];
		const opposite = heights[near + quads + 2];
		const fx = u - ix;
		const fz = v - iz;
		const nextX = heights[near + quads + 1];
		const nextZ = heights[near + 1];
		const first = fx + fz < 1;
		const alongX = first ? nextX - corner : opposite - nextZ;
		const alongZ = first ? nextZ - corner : opposite - nextX;
		slope.x = alongX / step;
		slope.z = alongZ / step;
		return first ? corner + fx * alongX + fz * alongZ : opposite - (1 - fx) * alongX - (1 - fz) * alongZ;
	}
}
