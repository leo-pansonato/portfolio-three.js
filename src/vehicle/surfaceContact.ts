import { RaycastHit, Vec3Like } from "../physics/PhysicsWorld";
import { SurfaceProbe, SurfaceSample } from "../world/SurfaceProbe";

/** Quanto o piso pode estar acima da fixação e ainda ser o desta roda (m): descarta a ponte que passa por cima */
const MAX_HEIGHT_ABOVE_ORIGIN = 0.3;
/** Consultas por roda: fixo, para o resultado não depender de convergência */
const SAMPLES = 2;

/**
 * Onde a linha da suspensão encontra o piso, no formato de um raio. Cruza a linha com o plano do piso sob a origem
 * e repete no ponto encontrado, o que acompanha inclinação e curvatura suaves.
 * @param direction unitária, no mundo
 * @param maxDistance alcance (m)
 * @param sample temporário da consulta
 * @param out reescrito só quando há contato; `body` é null, porque o piso não se move
 * @returns false sem piso no alcance ou com a linha apontando para fora dele (carro capotado)
 */
export function surfaceContact(
	surface: SurfaceProbe,
	origin: Vec3Like,
	direction: Vec3Like,
	maxDistance: number,
	sample: SurfaceSample,
	out: RaycastHit,
): boolean {
	const maxY = origin.y + MAX_HEIGHT_ABOVE_ORIGIN;
	const normal = sample.normal;
	let x = origin.x;
	let z = origin.z;
	let distance = 0;
	for (let i = 0; i < SAMPLES; i++) {
		if (!surface.sample(x, z, maxY, sample)) return false;
		const approach = normal.x * direction.x + normal.y * direction.y + normal.z * direction.z;
		if (approach >= 0) return false;
		const height = normal.x * (x - origin.x) + normal.y * (sample.height - origin.y) + normal.z * (z - origin.z);
		// piso acima da origem: suspensão toda comprimida, como um raio que nasce dentro do sólido
		distance = Math.max(0, height / approach);
		if (distance > maxDistance) return false;
		x = origin.x + direction.x * distance;
		z = origin.z + direction.z * distance;
	}
	out.distance = distance;
	out.point.x = x;
	out.point.y = origin.y + direction.y * distance;
	out.point.z = z;
	out.normal.x = normal.x;
	out.normal.y = normal.y;
	out.normal.z = normal.z;
	out.body = null;
	return true;
}
