import { describe, expect, it } from "vitest";

import { computeVehicleSound, createVehicleSoundParams } from "../../src/audio/vehicleSound";
import { getVehicleDefinition } from "../../src/data/vehicles";
import { STANDARD_GRAVITY, createVehicleTelemetry, createWheelTelemetry } from "../../src/vehicle/VehicleTelemetry";

describe("parâmetros dos sons de pneus, piso e vento", () => {
	const bmw = getVehicleDefinition("bmw_f82")!;
	const { mass, wheelRadius, suspensionRestLength } = bmw.physics;

	function telemetryAt(speed: number) {
		const telemetry = createVehicleTelemetry();
		telemetry.speed = telemetry.forwardSpeed = speed;
		for (let i = 0; i < 4; i++) {
			const wheel = createWheelTelemetry(suspensionRestLength);
			wheel.inContact = true;
			wheel.suspensionForce = (mass * STANDARD_GRAVITY) / 4;
			wheel.angularVelocity = speed / wheelRadius;
			telemetry.wheels.push(wheel);
		}
		return telemetry;
	}
	const sound = (telemetry: ReturnType<typeof telemetryAt>) =>
		computeVehicleSound(telemetry, bmw, createVehicleSoundParams());

	it("rolando dentro da aderência não há deslize", () => {
		const params = sound(telemetryAt(20));
		expect(params).toEqual({ ...createVehicleSoundParams(), speed: 20, rolling: 1 });
	});

	it("metade do carro na areia: a média do rolamento e o piso da roda que mais desliza", () => {
		const telemetry = telemetryAt(20);
		for (const i of [1, 3]) Object.assign(telemetry.wheels[i], { surfaceLooseness: 1, surfaceRoughness: 0.6 });
		Object.assign(telemetry.wheels[3], { angularVelocity: 0, normalizedSlip: 5 });
		const params = sound(telemetry);
		expect(params.looseness).toBeCloseTo(0.5);
		expect(params.roughness).toBeCloseTo(0.3);
		expect(params.rearLooseness).toBe(1);
		expect(params.frontLooseness).toBe(0);
	});

	it("separa os eixos e usa a roda que mais desliza, com a carga dela", () => {
		const telemetry = telemetryAt(20);
		Object.assign(telemetry.wheels[2], { angularVelocity: 0, normalizedSlip: 5 });
		Object.assign(telemetry.wheels[3], { angularVelocity: 10 / wheelRadius, normalizedSlip: 5 });
		telemetry.wheels[2].suspensionForce *= 1.5;
		const params = sound(telemetry);
		expect(params.frontSlide).toBe(0);
		expect(params.rearSlide).toBeCloseTo(20);
		expect(params.rearLoad).toBeCloseTo(1.5);
	});

	it("no ar não desliza nem rola", () => {
		const telemetry = telemetryAt(20);
		for (const wheel of telemetry.wheels) Object.assign(wheel, { inContact: false, normalizedSlip: 9 });
		const params = sound(telemetry);
		expect(params.rolling).toBe(0);
		expect(params.frontSlide + params.rearSlide).toBe(0);
	});
});
