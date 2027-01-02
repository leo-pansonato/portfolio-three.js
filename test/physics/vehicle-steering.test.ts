import { describe, expect, it } from "vitest";
import { VEHICLE_DEFINITIONS } from "../../src/data/vehicles";
import { DriveInput } from "../support/sim";
import { createVehicleRig } from "../support/vehicleRig";

const FAST = [100, 150, 200];

/** Maior aceleração lateral (g) nos 2 s depois de mexer no volante por `seconds` */
async function respond(id: string, kmh: number, seconds: number, move: Partial<DriveInput> | number) {
	const rig = await createVehicleRig(VEHICLE_DEFINITIONS[id], 1 / 60, 4000);
	const speed = kmh / 3.6;
	rig.steps(60);
	const { position, quaternion } = rig.snapshot();
	rig.physics.restoreChassisState({
		position,
		rotation: quaternion,
		linearVelocity: { x: speed, y: 0, z: 0 },
		angularVelocity: { x: 0, y: 0, z: 0 },
	});
	const hold = () => (rig.analog.throttle = Math.min(1, Math.max(0, speed - rig.physics.forwardSpeed())));
	rig.steps(30, hold);
	let lateral = 0;
	for (let i = 0; i < 120; i++) {
		const moving = i < seconds * 60;
		if (typeof move === "number") rig.analog.steer = moving ? move : 0;
		else for (const key of Object.keys(move) as (keyof DriveInput)[]) rig.input[key] = moving;
		rig.steps(1, hold);
		lateral = Math.max(lateral, Math.abs(rig.physics.telemetry.lateralAccelerationG));
	}
	rig.dispose();
	return lateral;
}

describe.each(Object.keys(VEHICLE_DEFINITIONS))("direção em velocidade — %s", (id) => {
	it.each(FAST)("a %i km/h, um toque de 0,1 s na tecla já vira, com menos da metade da aderência", async (kmh) => {
		const lateral = await respond(id, kmh, 0.1, { left: true });
		expect(lateral).toBeGreaterThan(0.15);
		expect(lateral).toBeLessThan(0.45);
	});

	it.each(FAST)("a %i km/h, o analógico pede aderência em proporção", async (kmh) => {
		const full = await respond(id, kmh, 1.5, 1);
		expect(full).toBeGreaterThan(0.85);
		expect(await respond(id, kmh, 1.5, 0.1)).toBeLessThan(0.2 * full);
		const half = await respond(id, kmh, 1.5, 0.5);
		expect(half).toBeGreaterThan(0.4 * full);
		expect(half).toBeLessThan(0.65 * full);
	});

	it.each(FAST)("a %i km/h, segurar a tecla ainda usa toda a aderência", async (kmh) => {
		expect(await respond(id, kmh, 1.5, { right: true })).toBeGreaterThan(0.85);
	});
});
