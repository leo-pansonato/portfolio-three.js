import { SURFACES } from "../../data/surfaces";
import { VehicleDefinition } from "../../data/vehicles/types";
import type { PhysicsWorld } from "../../physics/PhysicsWorld";
import { aerodynamicDragForce } from "../../vehicle/aerodynamics";
import { STANDARD_GRAVITY } from "../../vehicle/VehicleTelemetry";
import FlatSurface from "../../world/FlatSurface";
import { driveLap } from "./lap";
import { createTestDrive, STEP } from "./testDrive";

/** O que muda num carro com outras peças, para comparar antes de comprar */
export interface VehicleFigures {
	/** Potência máxima (W) */
	readonly power: number;
	/** Torque máximo (N·m) */
	readonly torque: number;
	/** Massa (kg) */
	readonly mass: number;
	/** Parte do peso sobre o eixo dianteiro (0–1) */
	readonly frontWeight: number;
	/** Velocidade máxima no plano (m/s) */
	readonly topSpeed: number;
	/** Força que as rodas motrizes passam à areia, em relação ao peso do carro (g) */
	readonly looseTraction: number;
	/** De 0 a 100 km/h (s) */
	readonly launch: number;
	/** De 80 a 160 km/h (s) */
	readonly overtake: number;
	/** De 100 km/h a 0 (m) */
	readonly braking: number;
	/** Aceleração lateral sustentada a 120 km/h (g) */
	readonly cornering: number;
	/** Inclinação da carroceria nessa curva (°) */
	readonly roll: number;
	/** Até onde o freio esquenta sem perder força (°C) */
	readonly brakeHeat: number;
	/** Uma volta na pista de prova, com largada parada (s) */
	readonly lap: number;
}

const KMH = 1 / 3.6;

/**
 * Dirige o carro num plano, com a física e a eletrônica do jogo: acelera até 160 km/h, freia até parar e faz uma curva
 * a 120 km/h; depois, dá uma volta na pista de prova. São cerca de 90 s simulados; cada `yield` devolve a vez ao
 * navegador.
 * @param world mundo vazio, só para esta medição
 */
export function* measureFigures(world: PhysicsWorld, definition: VehicleDefinition): Generator<void, VehicleFigures> {
	const drive = createTestDrive(world, new FlatSurface(5000), definition);
	const { input, physics, run } = drive;
	const reach = (kmh: number) => run(() => physics.forwardSpeed() >= kmh * KMH);

	yield* run((steps) => steps >= 90);
	input.throttle = 1;
	const to80 = yield* reach(80);
	const to100 = yield* reach(100);
	const to160 = yield* reach(160);

	Object.assign(input, { throttle: 0, brake: 1 });
	yield* run(() => physics.forwardSpeed() <= 100 * KMH);
	let braking = 0;
	yield* run(() => {
		braking += physics.forwardSpeed() * STEP;
		return physics.forwardSpeed() < 0.5;
	});

	Object.assign(input, { throttle: 1, brake: 0 });
	yield* reach(120);
	input.steer = 1;
	let lateral = 0;
	let tilt = 0;
	const rotation = { x: 0, y: 0, z: 0, w: 1 };
	const [settle, sample] = [60, 60];
	yield* run((steps) => {
		input.throttle = Math.min(1, Math.max(0, 0.5 * (120 * KMH - physics.forwardSpeed())));
		if (steps > settle) {
			const { x, y, z, w } = physics.chassisBody.getRotation(rotation);
			lateral += Math.abs(physics.telemetry.lateralAccelerationG) / sample;
			// altura da ponta do eixo lateral: o seno da inclinação, que em poucos graus é o próprio ângulo (rad)
			tilt += Math.abs(2 * (y * z - w * x)) / sample;
		}
		return steps >= settle + sample;
	});

	drive.dispose();
	return {
		power: peakPower(definition),
		torque: Math.max(...definition.powertrain.torqueCurve.map(({ torque }) => torque)),
		mass: definition.physics.mass,
		frontWeight: frontWeight(definition),
		topSpeed: topSpeed(definition),
		looseTraction: looseTraction(definition),
		launch: (to80 + to100) * STEP,
		overtake: (to100 + to160) * STEP,
		braking,
		cornering: lateral,
		roll: (tilt * 180) / Math.PI,
		brakeHeat: definition.configs.brakeDiscs.fadeTemperature,
		lap: yield* driveLap(world, definition, lateral * STANDARD_GRAVITY, (100 * KMH * (100 * KMH)) / (2 * braking)),
	};
}

function frontWeight({ physics, wheels }: VehicleDefinition): number {
	const front = wheels.adjustments[0].position.x;
	const rear = wheels.adjustments[2].position.x;
	return (physics.centerOfMass.x - rear) / (front - rear);
}

/** Onde a força na roda, na melhor marcha, empata com o ar e o rolamento, ou o limitador corta (m/s) */
function topSpeed({ powertrain, physics, aerodynamics, configs }: VehicleDefinition): number {
	const radius = physics.wheelRadius;
	const rolling = (4 * configs.rollingResistanceTorque) / radius;
	let speed = 10;
	for (; speed < powertrain.topSpeed; speed += 0.25) {
		let force = 0;
		for (const gear of powertrain.gearRatios) {
			const ratio = gear * powertrain.finalDriveRatio;
			const rpm = ((speed / radius) * ratio * 30) / Math.PI;
			if (rpm <= powertrain.revLimitRpm)
				force = Math.max(
					force,
					(torqueAt(powertrain.torqueCurve, rpm) * ratio * powertrain.efficiency) / radius,
				);
		}
		if (force < rolling + aerodynamicDragForce(aerodynamics, speed)) return speed;
	}
	return powertrain.topSpeed;
}

function torqueAt(curve: VehicleDefinition["powertrain"]["torqueCurve"], rpm: number): number {
	const next = curve.findIndex((point) => point.rpm >= rpm);
	if (next < 0) return curve[curve.length - 1].torque;
	if (next === 0) return curve[0].torque;
	const [a, b] = [curve[next - 1], curve[next]];
	return a.torque + ((b.torque - a.torque) * (rpm - a.rpm)) / (b.rpm - a.rpm);
}

function looseTraction(definition: VehicleDefinition): number {
	const { tire, configs } = definition;
	const front = frontWeight(definition);
	const driven = { all: 1, front, rear: 1 - front }[configs.tractionDisplacement];
	return SURFACES.compactSand.grip * tire.longitudinal.peakFriction * tire.looseGrip * driven;
}

/** Maior potência da curva de torque (W) */
function peakPower({ powertrain }: VehicleDefinition): number {
	return Math.max(...powertrain.torqueCurve.map(({ rpm, torque }) => (torque * rpm * Math.PI) / 30));
}
