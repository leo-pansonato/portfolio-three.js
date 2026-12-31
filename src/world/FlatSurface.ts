import { SURFACES } from "../data/surfaces";
import { SurfaceProbe, SurfaceSample } from "./SurfaceProbe";

/** Asfalto plano em y = 0, quadrado e centrado na origem */
export default class FlatSurface implements SurfaceProbe {
	/** @param halfSize metade do lado (m); fora dele não há piso */
	constructor(readonly halfSize: number) {}

	sample(x: number, z: number, maxY: number, out: SurfaceSample): boolean {
		if (maxY < 0 || Math.abs(x) > this.halfSize || Math.abs(z) > this.halfSize) return false;
		out.height = 0;
		out.normal.x = 0;
		out.normal.y = 1;
		out.normal.z = 0;
		out.grip = SURFACES.asphalt.grip;
		out.rollingCoefficient = SURFACES.asphalt.rollingCoefficient;
		return true;
	}
}
