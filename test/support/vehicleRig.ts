import * as THREE from "three";
import { VehicleDefinition } from "../../src/data/vehicles/types";
import { PhysicsWorld } from "../../src/physics/PhysicsWorld";
import RapierPhysicsWorld from "../../src/physics/RapierPhysicsWorld";
import DriverAssists, { createAssistSettings } from "../../src/vehicle/assists/DriverAssists";
import { CounterSteerSettings, DEFAULT_COUNTER_STEER } from "../../src/vehicle/assists/counterSteer";
import VehicleControl from "../../src/vehicle/VehicleControl";
import VehiclePhysics from "../../src/vehicle/VehiclePhysics";
import { createVehicleState, VehicleState } from "../../src/vehicle/VehicleState";
import FlatSurface from "../../src/world/FlatSurface";
import { SurfaceProbe } from "../../src/world/SurfaceProbe";
import { DriveInput, ScriptedInput, SimHandle, VehicleSnapshot } from "./sim";

/**
 * Veículo montado a partir de uma `VehicleDefinition` qualquer (ex.: catálogo com parâmetros alterados),
 * sem Player nem VehicleView: mesmo pré-passo do Player (telemetria → controle → física) sobre um plano.
 */
export interface VehicleRig extends SimHandle {
	readonly input: DriveInput;
	readonly physics: VehiclePhysics;
	readonly physicsWorld: PhysicsWorld;
	/** Estado do controle (marcha, troca); o teste pode escrever nele entre passos */
	readonly state: VehicleState;
	readonly control: VehicleControl;
	/** Eletrônica do carro; o teste pode desligar partes em `settings` */
	readonly assists: DriverAssists;
	/** Ajustes do contraesterço; o teste pode mudá-los */
	readonly counterSteer: CounterSteerSettings;
	/** Avança `steps` passos fixos, chamando `onStep` depois de cada um */
	steps(count: number, onStep?: () => void): void;
	dispose(): void;
}

/**
 * @param surface piso que as rodas consultam
 * @param groundCollider colisor do plano; sem ele, só a consulta segura o carro
 */
export async function createVehicleRig(
	definition: VehicleDefinition,
	fixedTimeStep = 1 / 60,
	groundHalfSize = 1000,
	surface: SurfaceProbe = new FlatSurface(groundHalfSize),
	groundCollider = true,
): Promise<VehicleRig> {
	const physicsWorld: PhysicsWorld = await RapierPhysicsWorld.create(new THREE.Scene(), fixedTimeStep);
	if (groundCollider) {
		const ground = physicsWorld.createRigidBody({ type: "static", position: { x: 0, y: 0, z: 0 } });
		physicsWorld.createGroundCollider(ground, 0.8, groundHalfSize);
	}

	const scripted = new ScriptedInput();
	const state = createVehicleState(definition.powertrain.idleRpm);
	const control = new VehicleControl(definition, state);
	const physics = new VehiclePhysics(physicsWorld, surface, definition);
	const assists = new DriverAssists(definition, createAssistSettings());
	const counterSteer = { ...DEFAULT_COUNTER_STEER };
	physicsWorld.addPreStepCallback((dt) => {
		physics.updateTelemetry(dt, state);
		physics.savePreviousWheelStates();
		control.steeringHelp = assists.settings.steering;
		control.counterSteer = assists.settings.counterSteer ? counterSteer : null;
		const commands = control.step(
			scripted,
			physics.forwardSpeed(),
			dt,
			physics.drivenWheelSpeed(),
			physics.engineRpm(),
			physics.frontTravelAngle(),
			physics.rearTravelAngle(),
		);
		physics.fadeBrakes(commands);
		assists.step(commands, physics.telemetry, dt);
		physics.applyCommands(commands, dt);
		physics.updateVehicle(dt);
	});

	return {
		input: scripted.state,
		analog: scripted.analog,
		physics,
		physicsWorld,
		state,
		control,
		assists,
		counterSteer,
		frame(deltaTime: number): void {
			physicsWorld.update(deltaTime);
		},
		steps(count: number, onStep?: () => void): void {
			for (let i = 0; i < count; i++) {
				physicsWorld.update(fixedTimeStep);
				onStep?.();
			}
		},
		snapshot(): VehicleSnapshot {
			const body = physics.chassisBody;
			return {
				position: body.getPosition({ x: 0, y: 0, z: 0 }),
				velocity: body.getLinearVelocity({ x: 0, y: 0, z: 0 }),
				quaternion: body.getRotation({ x: 0, y: 0, z: 0, w: 1 }),
				hudSpeed: physics.forwardSpeed() * 3.6,
			};
		},
		dispose(): void {
			physics.destroy();
			physicsWorld.dispose();
		},
	};
}

/** Cópia profunda e mutável de uma definição, para testes que alteram parâmetros */
export function cloneDefinition(definition: VehicleDefinition): VehicleDefinition {
	return structuredClone(definition);
}
