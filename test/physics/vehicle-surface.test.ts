import { describe, expect, it } from "vitest";
import { bmwF82 } from "../../src/data/vehicles/bmwF82";
import { mercedesG63 } from "../../src/data/vehicles/mercedesG63";
import VehiclePhysics from "../../src/vehicle/VehiclePhysics";
import FlatSurface from "../../src/world/FlatSurface";
import { createVehicleRig, VehicleRig } from "../support/vehicleRig";

const STEP = 1 / 60;

/** Acelera, curva e freia; devolve a posição final (m) */
function drive(rig: VehicleRig) {
	rig.steps(90);
	Object.assign(rig.input, { throttle: true });
	rig.steps(180);
	Object.assign(rig.input, { right: true });
	rig.steps(60);
	Object.assign(rig.input, { throttle: false, right: false, brake: true });
	rig.steps(60);
	return rig.snapshot().position;
}

describe.each([
	["bmw_f82", bmwF82],
	["mercedes_g63", mercedesG63],
])("piso consultado pelas rodas (%s)", (_id, definition) => {
	it("sem colisor de chão, dirige como sobre o colisor", async () => {
		const collider = await createVehicleRig(definition);
		const probe = await createVehicleRig(definition, STEP, 1000, new FlatSurface(1000), false);
		// a Rapier só enxerga colisores depois do primeiro passo; aqui os dois mundos já começam vendo o chão
		for (const rig of [collider, probe]) rig.steps(1);
		for (const rig of [collider, probe]) rig.physics.placeOnSurface(VehiclePhysics.START_POSITION, { x: 1, z: 0 });
		const [a, b] = [drive(collider), drive(probe)];
		expect(a.x).toBeGreaterThan(20);
		expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)).toBeLessThan(0.01);
		collider.dispose();
		probe.dispose();
	});

	it("a roda sobe em objeto que está acima do piso", async () => {
		const rig = await createVehicleRig(definition);
		const wheel = definition.wheels.adjustments[0].position;
		const box = rig.physicsWorld.createRigidBody({
			type: "static",
			position: { x: wheel.x, y: 0.05, z: 3 + wheel.z },
		});
		rig.physicsWorld.createCollider({ shape: "cuboid", halfExtents: { x: 0.4, y: 0.05, z: 0.3 } }, box);
		rig.steps(180);
		const [raised, , , rear] = rig.physics.telemetry.wheels;
		expect(raised.inContact).toBe(true);
		expect(raised.suspensionLength).toBeLessThan(rear.suspensionLength);
		rig.dispose();
	});
});

it("nascer perto do chão não joga o carro para cima", async () => {
	const rig = await createVehicleRig(mercedesG63);
	let fastest = 0;
	rig.steps(10, () => (fastest = Math.max(fastest, rig.snapshot().velocity.y)));
	expect(fastest).toBeLessThan(1);
	rig.dispose();
});
