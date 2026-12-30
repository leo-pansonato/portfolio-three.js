import { describe, expect, it } from "vitest";
import { createRaycastHit } from "../../src/physics/PhysicsWorld";
import { surfaceContact } from "../../src/vehicle/surfaceContact";
import FlatSurface from "../../src/world/FlatSurface";
import { createSurfaceSample, SurfaceProbe } from "../../src/world/SurfaceProbe";

const DOWN = { x: 0, y: -1, z: 0 };
const flat = new FlatSurface(100);

function contact(surface: SurfaceProbe, origin: { x: number; y: number; z: number }, direction = DOWN, reach = 1) {
	const hit = createRaycastHit();
	return surfaceContact(surface, origin, direction, reach, createSurfaceSample(), hit) ? hit : null;
}

describe("contato da suspensão com o piso", () => {
	it("mede a distância na vertical e na diagonal", () => {
		expect(contact(flat, { x: 3, y: 0.6, z: -2 })).toMatchObject({
			distance: 0.6,
			point: { x: 3, y: 0, z: -2 },
			normal: { x: 0, y: 1, z: 0 },
			body: null,
		});
		const tilt = 0.2;
		const hit = contact(flat, { x: 0, y: 0.6, z: 0 }, { x: Math.sin(tilt), y: -Math.cos(tilt), z: 0 })!;
		expect(hit.distance).toBeCloseTo(0.6 / Math.cos(tilt), 12);
		expect(hit.point.x).toBeCloseTo(0.6 * Math.tan(tilt), 12);
	});

	it("não acha piso fora do alcance, fora do mundo nem com o carro capotado", () => {
		expect(contact(flat, { x: 0, y: 1.01, z: 0 })).toBeNull();
		expect(contact(flat, { x: 100.1, y: 0.5, z: 0 })).toBeNull();
		expect(contact(flat, { x: 0, y: 0.5, z: 0 }, { x: 0, y: 1, z: 0 })).toBeNull();
	});

	it("piso pouco acima da fixação comprime tudo; ponte acima dela é ignorada", () => {
		expect(contact(flat, { x: 0, y: -0.2, z: 0 })?.distance).toBe(0);
		expect(contact(flat, { x: 0, y: -0.5, z: 0 })).toBeNull();
	});

	it("acerta a rampa mesmo com a linha inclinada", () => {
		const slope = 0.12;
		const length = Math.hypot(1, slope);
		const ramp: SurfaceProbe = {
			sample(x, _z, maxY, out) {
				if (slope * x > maxY) return false;
				out.height = slope * x;
				Object.assign(out.normal, { x: -slope / length, y: 1 / length, z: 0 });
				return true;
			},
		};
		const hit = contact(ramp, { x: 10, y: 1.8, z: 0 }, { x: 0.3, y: -Math.sqrt(1 - 0.09), z: 0 })!;
		expect(hit.point.y).toBeCloseTo(slope * hit.point.x, 12);
	});
});
