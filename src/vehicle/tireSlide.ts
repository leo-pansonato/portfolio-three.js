import { cos, hypot, sin } from "../core/math";
import { VehicleTelemetry } from "./VehicleTelemetry";

/**
 * Velocidade com que a borracha de uma roda desliza no piso (m/s): diferença entre a banda de rodagem e o
 * contato, somada à deriva. Zero sem contato ou abaixo do pico de aderência, em que o pneu só deforma.
 */
export function tireSlideSpeed(telemetry: Readonly<VehicleTelemetry>, index: number, wheelRadius: number): number {
	const wheel = telemetry.wheels[index];
	if (!wheel?.inContact || wheel.normalizedSlip <= 1) return 0;
	const along = telemetry.speed * cos(wheel.slipAngle) * Math.sign(telemetry.forwardSpeed || 1);
	const across = telemetry.speed * sin(wheel.slipAngle);
	const slide = hypot(wheel.angularVelocity * wheelRadius - along, across);
	// entrada gradual logo depois do pico
	return slide * Math.min(1, (wheel.normalizedSlip - 1) / 0.5);
}
