import { VehicleDefinition } from "../../data/vehicles/types";
import type { InputFrame } from "../../input/InputFrame";
import type { PhysicsWorld } from "../../physics/PhysicsWorld";
import DriverAssists, { createAssistSettings } from "../../vehicle/assists/DriverAssists";
import { DEFAULT_COUNTER_STEER } from "../../vehicle/assists/counterSteer";
import { driveStep } from "../../vehicle/driveStep";
import VehicleControl from "../../vehicle/VehicleControl";
import VehiclePhysics from "../../vehicle/VehiclePhysics";
import { createVehicleState } from "../../vehicle/VehicleState";
import type { SurfaceProbe } from "../../world/SurfaceProbe";

/** Passo da medição (s) */
export const STEP = 1 / 60;
/** Passos entre uma pausa e outra: poucos milissegundos de conta */
const SLICE = 100;
/** Ninguém leva mais que isto numa fase (passos) */
const PHASE_LIMIT = 180 / STEP;

/** Carro dirigido por um programa, com a física e a eletrônica do jogo, sem aparecer na tela */
export interface TestDrive {
	readonly physics: VehiclePhysics;
	/** Comandos do próximo passo */
	readonly input: { -readonly [K in keyof InputFrame]: InputFrame[K] };
	/** Anda até `done`, e devolve quantos passos levou; cada `yield` devolve a vez ao navegador */
	run(done: (steps: number) => boolean): Generator<void, number>;
	dispose(): void;
}

/** @param world mundo vazio, com passo de 1/60 s */
export function createTestDrive(world: PhysicsWorld, surface: SurfaceProbe, definition: VehicleDefinition): TestDrive {
	const input = { throttle: 0, brake: 0, steer: 0, steerDigital: false, handbrake: false, boost: false };
	const state = createVehicleState(definition.powertrain.idleRpm);
	const control = new VehicleControl(definition, state);
	const physics = new VehiclePhysics(world, surface, definition);
	const assists = new DriverAssists(definition, createAssistSettings());
	const onStep = (dt: number) => {
		physics.updateTelemetry(dt, state);
		physics.savePreviousWheelStates();
		driveStep(physics, control, assists, input, DEFAULT_COUNTER_STEER, dt);
		physics.updateVehicle(dt);
	};
	world.addPreStepCallback(onStep);
	return {
		physics,
		input,
		*run(done) {
			let steps = 0;
			while (!done(steps) && steps < PHASE_LIMIT) {
				world.update(STEP);
				if (++steps % SLICE === 0) yield;
			}
			return steps;
		},
		dispose() {
			world.removePreStepCallback(onStep);
			physics.destroy();
		},
	};
}
