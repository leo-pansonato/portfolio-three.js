import { beforeEach, describe, expect, it } from "vitest";
import { VehicleDefinition } from "../../src/data/vehicles/types";
import { bmwF82 } from "../../src/data/vehicles/bmwF82";
import { mercedesG63 } from "../../src/data/vehicles/mercedesG63";
import SafePoint from "../../src/vehicle/SafePoint";
import FlatSurface from "../../src/world/FlatSurface";
import RoadSurface from "../../src/world/road/RoadSurface";
import { createTrackRig, placeOnRoad } from "../support/trackRig";
import { createVehicleRig, VehicleRig } from "../support/vehicleRig";

const ZERO = { x: 0, y: 0, z: 0 };

/** Frente e topo do carro no mundo, e velocidade (m/s) */
function pose(rig: VehicleRig) {
	const { position, velocity, quaternion: q } = rig.snapshot();
	return {
		position,
		speed: Math.hypot(velocity.x, velocity.y, velocity.z),
		forward: { x: 1 - 2 * (q.y * q.y + q.z * q.z), y: 2 * (q.x * q.y + q.w * q.z), z: 2 * (q.x * q.z - q.w * q.y) },
		up: 1 - 2 * (q.x * q.x + q.z * q.z),
	};
}

describe.each<[string, VehicleDefinition]>([
	["bmw_f82", bmwF82],
	["mercedes_g63", mercedesG63],
])("volta ao último ponto seguro (%s)", (_id, definition) => {
	let rig: VehicleRig;
	let safePoint: SafePoint;
	let road: RoadSurface;
	let place: (s: number, d: number, speed: number) => void;

	beforeEach(async () => {
		const track = await createTrackRig(definition);
		rig = track.rig;
		road = new RoadSurface(track.strip, new FlatSurface(1000));
		safePoint = new SafePoint(rig.physics, road);
		rig.physicsWorld.addPreStepCallback(() => safePoint.step());
		const above = definition.physics.suspensionRestLength + definition.physics.wheelRadius;
		place = (s, d, speed) => placeOnRoad(rig, track.strip, s, d, above, speed);
		return () => rig.dispose();
	});

	it("depois de sair da via, volta parado, na via e alinhado a ela", () => {
		place(200, 0, 25);
		rig.steps(30);
		const lastOnRoad = pose(rig).position;
		// jogado para longe, capotado e girando
		rig.physics.restoreChassisState({
			position: { x: lastOnRoad.x, y: 3, z: lastOnRoad.z + 60 },
			rotation: { x: 1, y: 0, z: 0, w: 0 },
			linearVelocity: { x: 10, y: 2, z: 5 },
			angularVelocity: { x: 2, y: 1, z: 0 },
		});
		rig.steps(120);
		safePoint.restore();
		rig.steps(60);

		const now = pose(rig);
		const direction = { x: 0, z: 0 };
		expect(road.roadDirection(now.position.x, now.position.z, 1, direction)).toBe(true);
		expect(now.forward.x * direction.x + now.forward.z * direction.z).toBeGreaterThan(0.999);
		expect(Math.hypot(now.position.x - lastOnRoad.x, now.position.z - lastOnRoad.z)).toBeLessThan(1);
		expect(now.speed).toBeLessThan(0.1);
		expect(now.up).toBeGreaterThan(0.99);

		rig.input.throttle = true;
		rig.steps(180);
		expect(rig.physics.forwardSpeed()).toBeGreaterThan(10);
	});

	it("na subida, volta apoiado no piso inclinado", () => {
		// meio da rampa de 12%
		place(883, 0, 15);
		rig.steps(20);
		safePoint.restore();
		const { forward } = pose(rig);
		expect(forward.y).toBeGreaterThan(0.08);
		let fastest = 0;
		rig.steps(30, () => (fastest = Math.max(fastest, pose(rig).speed)));
		expect(fastest).toBeLessThan(1.5);
		expect(rig.physics.telemetry.wheels.every((wheel) => wheel.inContact)).toBe(true);
	});

	it("fora da via ou em ré, o ponto guardado não muda", () => {
		place(200, 0, 15);
		rig.steps(10);
		const safe = pose(rig).position;
		place(300, 9, 15);
		rig.steps(10);
		place(350, 0, -10);
		rig.steps(10);
		safePoint.restore();
		const { position } = pose(rig);
		expect(Math.hypot(position.x - safe.x, position.z - safe.z)).toBeLessThan(1);
	});
});

it("onde não há via, endireita o carro no lugar, com a mesma frente", async () => {
	const rig = await createVehicleRig(bmwF82);
	const safePoint = new SafePoint(rig.physics, new FlatSurface(1000));
	// de rodas para cima, com a frente para +Z
	rig.physics.restoreChassisState({
		position: { x: 40, y: 1, z: -20 },
		rotation: { x: Math.SQRT1_2, y: 0, z: Math.SQRT1_2, w: 0 },
		linearVelocity: ZERO,
		angularVelocity: ZERO,
	});
	const before = pose(rig);
	expect(before.up).toBeLessThan(-0.9);
	safePoint.restore();
	const after = pose(rig);
	expect(after.up).toBeCloseTo(1, 5);
	expect(after.position.x).toBeCloseTo(40, 5);
	expect(after.position.z).toBeCloseTo(-20, 5);
	expect(after.forward.x * before.forward.x + after.forward.z * before.forward.z).toBeCloseTo(1, 5);
	rig.dispose();
});

it("fora do mundo, volta à largada", async () => {
	const rig = await createVehicleRig(bmwF82);
	rig.physics.restoreChassisState({
		position: { x: 1500, y: -40, z: 0 },
		rotation: { ...ZERO, w: 1 },
		linearVelocity: { x: 0, y: -30, z: 0 },
		angularVelocity: ZERO,
	});
	new SafePoint(rig.physics, new FlatSurface(1000)).restore();
	expect(Math.hypot(pose(rig).position.x, pose(rig).position.z - 3)).toBeLessThan(0.01);
	rig.dispose();
});
