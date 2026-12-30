import { Vec3Like } from "../physics/PhysicsWorld";

/** Piso num ponto do mundo; reescrito no lugar por SurfaceProbe.sample */
export interface SurfaceSample {
	/** Altura do piso (m) */
	height: number;
	/** Normal do piso, unitária, em eixos do mundo */
	normal: Vec3Like;
}

export function createSurfaceSample(): SurfaceSample {
	return { height: 0, normal: { x: 0, y: 1, z: 0 } };
}

/**
 * Contrato entre o mundo e o carro: onde está o piso. O veículo só conhece isto; quem gera a pista o implementa.
 * O material (aderência, resistência, som) entra em SurfaceSample na T03.4 de docs/planejamento-jogo.
 */
export interface SurfaceProbe {
	/**
	 * Piso mais alto em (x, z) que não passe de `maxY` (m, mundo).
	 * @param out reescrito só quando há piso
	 * @returns false se não há piso ali
	 */
	sample(x: number, z: number, maxY: number, out: SurfaceSample): boolean;
}
