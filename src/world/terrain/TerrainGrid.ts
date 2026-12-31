/**
 * Alturas de um quadrado do terreno em grade regular. Cada quadrado da grade são dois triângulos com a diagonal de
 * (x, z) a (x + 1, z + 1): a mesma forma no desenho, na consulta das rodas e no colisor do Rapier.
 */
export default class TerrainGrid {
	/** Alturas (m), com z variando primeiro: `heights[iz + ix * (quads + 1)]` */
	readonly heights: Float32Array;
	/** Normais (x, y, z), na mesma ordem */
	readonly normals: Float32Array;
	/** Pontos por baixo da estrada: um triângulo só com eles não precisa ser desenhado */
	readonly covered: Uint8Array;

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

	/** Altura (m) num ponto do mundo dentro do quadrado; escreve a inclinação (m por m, em x e z) em `slope` */
	height(x: number, z: number, slope: { x: number; z: number }): number {
		const { heights, quads, step } = this;
		const u = (x - this.x) / step;
		const v = (z - this.z) / step;
		const ix = Math.min(quads - 1, Math.floor(u));
		const iz = Math.min(quads - 1, Math.floor(v));
		const near = iz + ix * (quads + 1);
		const corner = heights[near];
		const opposite = heights[near + quads + 2];
		const fx = u - ix;
		const fz = v - iz;
		const side = fx > fz ? heights[near + quads + 1] : heights[near + 1];
		const alongX = fx > fz ? side - corner : opposite - side;
		const alongZ = fx > fz ? opposite - side : side - corner;
		slope.x = alongX / step;
		slope.z = alongZ / step;
		return corner + fx * alongX + fz * alongZ;
	}
}
