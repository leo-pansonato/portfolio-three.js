import { SurfaceMaterial, SURFACES } from "../../src/data/surfaces";
import FlatSurface from "../../src/world/FlatSurface";
import { SurfaceProbe, SurfaceSample } from "../../src/world/SurfaceProbe";

/** Mundo sem piso: o carro cai */
export const NO_SURFACE: SurfaceProbe = { sample: () => false };

/** Rampa infinita que sobe `rise` m por metro para +X e `side` para +Z, passando pela largada (0, 0, 3) */
export function createSlope(rise: number, side: number): SurfaceProbe {
	const scale = 1 / Math.hypot(1, rise, side);
	return {
		sample(x, z, maxY, out) {
			const height = rise * x + side * (z - 3);
			if (height > maxY) return false;
			out.height = height;
			out.normal.x = -rise * scale;
			out.normal.y = scale;
			out.normal.z = -side * scale;
			Object.assign(out, SURFACES.asphalt);
			return true;
		},
	};
}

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
