import { VehicleDefinition } from "../../data/vehicles/types";
import type { InputFrame } from "../../input/InputFrame";
import type { PhysicsWorld } from "../../physics/PhysicsWorld";
import DriverAssists, { createAssistSettings } from "../../vehicle/assists/DriverAssists";
import { DEFAULT_COUNTER_STEER } from "../../vehicle/assists/counterSteer";
import { driveStep } from "../../vehicle/driveStep";
import VehicleControl from "../../vehicle/VehicleControl";
import VehiclePhysics from "../../vehicle/VehiclePhysics";
import { createVehicleState } from "../../vehicle/VehicleState";
import FlatSurface from "../../world/FlatSurface";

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
}

const STEP = 1 / 60;
const KMH = 1 / 3.6;
/** Passos entre uma pausa e outra: poucos milissegundos de conta */
const SLICE = 100;
/** Nenhum carro leva mais que isso numa fase (passos) */
const PHASE_LIMIT = 60 * 60;

/**
 * Dirige o carro num plano, com a física e a eletrônica do jogo: acelera até 160 km/h, freia até parar e faz uma curva
 * a 120 km/h. São cerca de 30 s simulados; cada `yield` devolve a vez ao navegador.
 * @param world mundo vazio, só para esta medição
 */
export function* measureFigures(world: PhysicsWorld, definition: VehicleDefinition): Generator<void, VehicleFigures> {
	const input = { throttle: 0, brake: 0, steer: 0, steerDigital: false, handbrake: false, boost: false };
	const state = createVehicleState(definition.powertrain.idleRpm);
	const control = new VehicleControl(definition, state);
	const physics = new VehiclePhysics(world, new FlatSurface(5000), definition);
	const assists = new DriverAssists(definition, createAssistSettings());
	world.addPreStepCallback((dt) => {
		physics.updateTelemetry(dt, state);
		physics.savePreviousWheelStates();
		driveStep(physics, control, assists, input satisfies InputFrame, DEFAULT_COUNTER_STEER, dt);
		physics.updateVehicle(dt);
	});

	/** Anda até `done`, e devolve quantos passos levou */
	function* run(done: (steps: number) => boolean): Generator<void, number> {
		let steps = 0;
		while (!done(steps) && steps < PHASE_LIMIT) {
			world.update(STEP);
			if (++steps % SLICE === 0) yield;
		}
		return steps;
	}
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

	physics.destroy();
	return {
		power: peakPower(definition),
		mass: definition.physics.mass,
		launch: (to80 + to100) * STEP,
		overtake: (to100 + to160) * STEP,
		braking,
		cornering: lateral,
		roll: (tilt * 180) / Math.PI,
		brakeHeat: definition.configs.brakeDiscs.fadeTemperature,
	};
}

/** Maior potência da curva de torque (W) */
function peakPower({ powertrain }: VehicleDefinition): number {
	return Math.max(...powertrain.torqueCurve.map(({ rpm, torque }) => (torque * rpm * Math.PI) / 30));
}
