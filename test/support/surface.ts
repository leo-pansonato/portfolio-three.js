import { SurfaceMaterial } from "../../src/data/surfaces";
import FlatSurface from "../../src/world/FlatSurface";
import { SurfaceProbe, SurfaceSample } from "../../src/world/SurfaceProbe";

/** Mundo sem piso: o carro cai */
export const NO_SURFACE: SurfaceProbe = { sample: () => false };

/** Piso plano com um material de cada lado da linha z = `edge` (m); à direita de quem anda para +X, z é maior */
export class SplitSurface extends FlatSurface {
	constructor(
		private readonly left: SurfaceMaterial,
		private readonly right: SurfaceMaterial,
		private readonly edge = 3,
	) {
		super(1000);
	}

	sample(x: number, z: number, maxY: number, out: SurfaceSample): boolean {
		if (!super.sample(x, z, maxY, out)) return false;
		const { grip, rollingCoefficient } = z > this.edge ? this.right : this.left;
		out.grip = grip;
		out.rollingCoefficient = rollingCoefficient;
		return true;
	}
}
