import { SURFACES, SurfaceMaterial } from "../data/surfaces";
import { Vec3Like } from "../physics/PhysicsWorld";

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/** Piso num ponto do mundo; reescrito no lugar por SurfaceProbe.sample */
export interface SurfaceSample extends Mutable<SurfaceMaterial> {
	/** Altura do piso (m) */
	height: number;
	/** Normal do piso, unitária, em eixos do mundo */
	normal: Vec3Like;
}

export function createSurfaceSample(): SurfaceSample {
	return { height: 0, normal: { x: 0, y: 1, z: 0 }, ...SURFACES.asphalt };
}

/**
 * Contrato entre o mundo e o carro: onde está o piso e o que ele faz com o pneu. O veículo só conhece isto; quem gera
 * a pista o implementa.
 */
export interface SurfaceProbe {
	/**
	 * Piso mais alto em (x, z) que não passe de `maxY` (m, mundo).
	 * @param out reescrito só quando há piso
	 * @returns false se não há piso ali
	 */
	sample(x: number, z: number, maxY: number, out: SurfaceSample): boolean;

	/**
	 * Sentido da via em (x, z), no plano e unitário; ausente onde não há vias.
	 * @param margin distância mínima até a borda da via (m)
	 * @returns false se o ponto não está na via
	 */
	roadDirection?(x: number, z: number, margin: number, out: { x: number; z: number }): boolean;
}
