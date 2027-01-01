import { MutableMaterial, SURFACES } from "../data/surfaces";
import { Vec3Like } from "../physics/PhysicsWorld";

/** Piso num ponto do mundo; reescrito no lugar por SurfaceProbe.sample */
export interface SurfaceSample extends MutableMaterial {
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
	 * Sentido da via em que um carro está, no plano e unitário; ausente onde não há vias.
	 * @param position centro do carro (m)
	 * @param margin distância mínima até a borda da via (m)
	 * @returns false se ele não está na via, mesmo passando por baixo de uma ponte ou por cima de um túnel
	 */
	roadDirection?(position: Readonly<Vec3Like>, margin: number, out: { x: number; z: number }): boolean;
}
