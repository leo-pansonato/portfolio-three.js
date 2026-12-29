import { describe, expect, it } from "vitest";
import { tireSlideSpeed } from "../../src/vehicle/tireSlide";
import { createVehicleTelemetry, createWheelTelemetry, WheelTelemetry } from "../../src/vehicle/VehicleTelemetry";

const RADIUS = 0.33; // m

function telemetryWith(speed: number, wheel: Partial<WheelTelemetry>) {
	const telemetry = createVehicleTelemetry();
	telemetry.speed = Math.abs(speed);
	telemetry.forwardSpeed = speed;
	telemetry.wheels.push(Object.assign(createWheelTelemetry(0.3), { inContact: true, ...wheel }));
	return telemetry;
}

describe("tireSlideSpeed", () => {
	it("é zero rolando dentro da aderência e no ar", () => {
		const rolling = { angularVelocity: 20 / RADIUS, normalizedSlip: 0.8 };
		expect(tireSlideSpeed(telemetryWith(20, rolling), 0, RADIUS)).toBe(0);
		const airborne = { angularVelocity: 200, normalizedSlip: 5, inContact: false };
		expect(tireSlideSpeed(telemetryWith(20, airborne), 0, RADIUS)).toBe(0);
	});

	it("roda travada desliza à velocidade do carro, à frente e em ré", () => {
		const locked = { angularVelocity: 0, normalizedSlip: 4 };
		expect(tireSlideSpeed(telemetryWith(15, locked), 0, RADIUS)).toBeCloseTo(15);
		expect(tireSlideSpeed(telemetryWith(-15, locked), 0, RADIUS)).toBeCloseTo(15);
	});

	it("patinando parado desliza à velocidade da banda; de lado, à componente lateral", () => {
		const spinning = { angularVelocity: 30, normalizedSlip: 6 };
		expect(tireSlideSpeed(telemetryWith(0, spinning), 0, RADIUS)).toBeCloseTo(30 * RADIUS);
		const slipAngle = 0.5;
		const drifting = { angularVelocity: (20 * Math.cos(slipAngle)) / RADIUS, normalizedSlip: 3, slipAngle };
		expect(tireSlideSpeed(telemetryWith(20, drifting), 0, RADIUS)).toBeCloseTo(20 * Math.sin(slipAngle));
	});
});
