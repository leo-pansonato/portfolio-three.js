import { describe, expect, it } from "vitest";
import { SURFACES, SurfaceMaterial } from "../../src/data/surfaces";
import { VehicleDefinition } from "../../src/data/vehicles/types";
import { bmwF82 } from "../../src/data/vehicles/bmwF82";
import { mercedesG63 } from "../../src/data/vehicles/mercedesG63";
import { SplitSurface } from "../support/surface";
import { createVehicleRig } from "../support/vehicleRig";

const { asphalt, compactSand } = SURFACES;

/** Carro assentado e lançado para +X a `speed` (m/s), com um piso de cada lado */
async function launch(definition: VehicleDefinition, left: SurfaceMaterial, right: SurfaceMaterial, speed: number) {
	const rig = await createVehicleRig(definition, 1 / 60, 1000, new SplitSurface(left, right));
	rig.steps(120);
	const { position, quaternion } = rig.snapshot();
	rig.physics.restoreChassisState({
		position,
		rotation: quaternion,
		linearVelocity: { x: speed, y: 0, z: 0 },
		angularVelocity: { x: 0, y: 0, z: 0 },
	});
	return rig;
}

/** Freia de 80 km/h até quase parar: distância (m) e maior desvio de rumo (graus; positivo à esquerda) */
async function brake(definition: VehicleDefinition, left: SurfaceMaterial, right: SurfaceMaterial) {
	const rig = await launch(definition, left, right, 80 / 3.6);
	const start = rig.snapshot().position.x;
	rig.input.brake = true;
	let heading = 0;
	for (let i = 0; i < 600 && rig.physics.forwardSpeed() > 1; i++) {
		rig.steps(1);
		const q = rig.snapshot().quaternion;
		const yaw = Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.y * q.y + q.z * q.z)) * (180 / Math.PI);
		if (Math.abs(yaw) > Math.abs(heading)) heading = yaw;
	}
	const distance = rig.snapshot().position.x - start;
	rig.dispose();
	return { distance, heading };
}

/** Desaceleração média (m/s²) em 1 s sem pedais, a partir de 72 km/h */
async function coast(definition: VehicleDefinition, surface: SurfaceMaterial) {
	const rig = await launch(definition, surface, surface, 20);
	rig.steps(30);
	const before = rig.physics.forwardSpeed();
	rig.steps(60);
	const after = rig.physics.forwardSpeed();
	rig.dispose();
	return before - after;
}

describe.each([
	["bmw_f82", bmwF82],
	["mercedes_g63", mercedesG63],
])("piso por roda (%s)", (_id, definition) => {
	it("na areia, a freada é mais longa na proporção da aderência", async () => {
		const onAsphalt = await brake(definition, asphalt, asphalt);
		const onSand = await brake(definition, compactSand, compactSand);
		// a resistência da areia ajuda a parar, então fica um pouco abaixo de 1 / aderência
		const ratio = onSand.distance / onAsphalt.distance;
		expect(ratio).toBeGreaterThan(1.3);
		expect(ratio).toBeLessThan(1 / compactSand.grip);
	});

	it("freando a 80 km/h com o lado direito na areia, puxa para o asfalto e desvia menos de 10°", async () => {
		const { heading, distance } = await brake(definition, asphalt, compactSand);
		expect(heading).toBeGreaterThan(0);
		expect(heading).toBeLessThan(10);
		const mirrored = await brake(definition, compactSand, asphalt);
		expect(mirrored.heading).toBeCloseTo(-heading, 0);
		expect(distance).toBeLessThan((await brake(definition, compactSand, compactSand)).distance);
	});

	it("arranca na areia com o controle de tração ligado", async () => {
		const rig = await launch(definition, compactSand, compactSand, 0);
		rig.input.throttle = true;
		rig.steps(480);
		expect(rig.physics.forwardSpeed() * 3.6).toBeGreaterThan(80);
		rig.dispose();
	});

	it("sem pedais, a areia segura o carro pela resistência ao rolamento", async () => {
		const extra = (await coast(definition, compactSand)) - (await coast(definition, asphalt));
		expect(extra / (9.82 * compactSand.rollingCoefficient)).toBeGreaterThan(0.85);
		expect(extra / (9.82 * compactSand.rollingCoefficient)).toBeLessThan(1.1);
	});
});
