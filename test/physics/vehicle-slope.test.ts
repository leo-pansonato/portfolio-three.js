import { describe, expect, it } from "vitest";
import { VehicleDefinition } from "../../src/data/vehicles/types";
import { bmwF82 } from "../../src/data/vehicles/bmwF82";
import { mercedesG63 } from "../../src/data/vehicles/mercedesG63";
import { createSlope } from "../support/surface";
import { createVehicleRig } from "../support/vehicleRig";

/** Quanto o carro anda em 10 s com o freio de mão, depois de assentar na rampa (m) */
async function slideOnSlope(definition: VehicleDefinition, rise: number, side: number): Promise<number> {
	const rig = await createVehicleRig(definition, 1 / 60, 1000, createSlope(rise, side), false);
	const pitch = Math.atan(rise) / 2;
	const roll = Math.atan(side) / 2;
	rig.physics.restoreChassisState({
		position: { x: 0, y: definition.physics.suspensionRestLength + definition.physics.wheelRadius, z: 3 },
		rotation: {
			x: -Math.sin(roll) * Math.cos(pitch),
			y: 0,
			z: Math.sin(pitch) * Math.cos(roll),
			w: Math.cos(roll) * Math.cos(pitch),
		},
		linearVelocity: { x: 0, y: 0, z: 0 },
		angularVelocity: { x: 0, y: 0, z: 0 },
	});
	rig.input.handbrake = true;
	rig.steps(120);
	const start = rig.snapshot().position;
	rig.steps(600);
	const end = rig.snapshot().position;
	rig.dispose();
	return Math.hypot(end.x - start.x, end.y - start.y, end.z - start.z);
}

describe.each([
	["bmw_f82", bmwF82],
	["mercedes_g63", mercedesG63],
])("parado em rampa (%s)", (_id, definition) => {
	it.each([
		["subindo", 0.2, 0],
		["descendo", -0.2, 0],
		["atravessado", 0, 0.2],
	])("%s 20%%, não escorrega", async (_name, rise, side) => {
		expect(await slideOnSlope(definition, rise, side)).toBeLessThan(0.01);
	});

	it("numa ladeira além da aderência do freio de mão, desce", async () => {
		expect(await slideOnSlope(definition, 0.9, 0)).toBeGreaterThan(5);
	});
});
