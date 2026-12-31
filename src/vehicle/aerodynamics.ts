import { hypot } from "../core/math";
import { VehicleAerodynamicsConfig } from "../data/vehicles/types";
import { Vec3Like } from "../physics/PhysicsWorld";

/** Densidade do ar ao nível do mar a 15 °C (kg/m³) */
export const AIR_DENSITY = 1.225;

/**
 * Módulo da força de arrasto 0,5·ρ·Cd·A·v² (N)
 * @param speed módulo da velocidade em relação ao ar (m/s)
 */
export function aerodynamicDragForce(config: Readonly<VehicleAerodynamicsConfig>, speed: number): number {
	return 0.5 * AIR_DENSITY * config.dragCoefficient * config.frontalArea * speed * speed;
}

/**
 * Módulo da pressão vertical 0,5·ρ·Cl·A·v² (N)
 * @param forwardSpeed velocidade para a frente (m/s); de ré as asas não trabalham
 */
export function aerodynamicDownforce(config: Readonly<VehicleAerodynamicsConfig>, forwardSpeed: number): number {
	const speed = Math.max(0, forwardSpeed);
	return 0.5 * AIR_DENSITY * config.downforceArea * speed * speed;
}

/**
 * Impulso de arrasto de um passo (N·s), oposto à velocidade, escrito em `out`
 * @param velocity velocidade do chassi no mundo (m/s)
 * @param dt passo de física (s)
 */
export function aerodynamicDragImpulse<T extends Vec3Like>(
	config: Readonly<VehicleAerodynamicsConfig>,
	velocity: Readonly<Vec3Like>,
	dt: number,
	out: T,
): T {
	const speed = hypot(velocity.x, velocity.y, velocity.z);
	const scale = speed > 0 ? (-aerodynamicDragForce(config, speed) * dt) / speed : 0;
	out.x = velocity.x * scale;
	out.y = velocity.y * scale;
	out.z = velocity.z * scale;
	return out;
}
