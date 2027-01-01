import { VehicleDefinition } from "../../data/vehicles/types";
import type { PhysicsWorld } from "../../physics/PhysicsWorld";
import { STANDARD_GRAVITY } from "../../vehicle/VehicleTelemetry";
import FlatSurface from "../../world/FlatSurface";
import { driveLap } from "./lap";
import { createTestDrive, STEP } from "./testDrive";

/** O que muda num carro com outras peças, para comparar antes de comprar */
export interface VehicleFigures {
	/** Potência máxima (W) */
	readonly power: number;
	/** Massa (kg) */
	readonly mass: number;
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
		mass: definition.physics.mass,
		launch: (to80 + to100) * STEP,
		overtake: (to100 + to160) * STEP,
		braking,
		cornering: lateral,
		roll: (tilt * 180) / Math.PI,
		brakeHeat: definition.configs.brakeDiscs.fadeTemperature,
		lap: yield* driveLap(world, definition, lateral * STANDARD_GRAVITY, (100 * KMH * (100 * KMH)) / (2 * braking)),
	};
}

/** Maior potência da curva de torque (W) */
function peakPower({ powertrain }: VehicleDefinition): number {
	return Math.max(...powertrain.torqueCurve.map(({ rpm, torque }) => (torque * rpm * Math.PI) / 30));
}
