import { describe, expect, it } from "vitest";
import { getVehicleDefinition } from "../../src/data/vehicles";
import { VehicleDefinition, VehicleDrivingConfig } from "../../src/data/vehicles/types";
import { createInputFrame, InputFrame } from "../../src/input/InputFrame";
import { magicFormula, peakSlip } from "../../src/vehicle/Tire";
import { SELF_STEER_SPEED } from "../../src/vehicle/assists/counterSteer";
import VehicleControl from "../../src/vehicle/VehicleControl";
import { createVehicleState, NEUTRAL_GEAR, REVERSE_GEAR } from "../../src/vehicle/VehicleState";

const DT = 1 / 60; // s

const CONFIG: VehicleDrivingConfig = Object.freeze({
	brakeTorque: { front: 1000, rear: 600 }, // N·m
	rollingResistanceTorque: 25, // N·m
	handbrakeTorque: 800, // N·m
	brakeDiscs: { heatCapacity: { front: 5000, rear: 4000 }, fadeTemperature: 500 },
	maxSteerVal: 0.5, // rad
	steerSpeed: 1, // rad/s
	steerReturn: 2, // rad/s
	tractionDisplacement: "rear",
});

const DEFINITION: VehicleDefinition = { ...getVehicleDefinition("bmw_f82")!, configs: CONFIG };
const POWERTRAIN = DEFINITION.powertrain;
const WHEEL_RADIUS = DEFINITION.physics.wheelRadius; // m

function setup() {
	const state = createVehicleState();
	const control = new VehicleControl(DEFINITION, state);
	const input = createInputFrame();
	const run = (steps: number, forwardSpeed = 0) => {
		for (let i = 0; i < steps; i++) control.step(input, forwardSpeed, DT);
		return control.commands;
	};
	return { state, control, input, run };
}

function inputOf(values: Partial<InputFrame>): InputFrame {
	return Object.assign(createInputFrame(), values);
}

/** Parte da força lateral máxima do pneu dianteiro, com o eixo andando em `travel` e as rodas em `angle` (rad) */
function gripBeyond(travel: number, angle: number): number {
	return magicFormula(DEFINITION.tire.lateral, Math.abs(angle - travel));
}

describe("VehicleControl — volante", () => {
	it("no analógico, rampa até o esterço máximo a 1,5 vez a velocidade do volante; esquerda é ângulo positivo", () => {
		const { input, run } = setup();
		input.steer = -1;

		expect(run(10).steeringAngle).toBeCloseTo(1.5 * CONFIG.steerSpeed * 10 * DT, 10);
		expect(run(60).steeringAngle).toBe(CONFIG.maxSteerVal);

		input.steer = 1;
		expect(run(120).steeringAngle).toBe(-CONFIG.maxSteerVal);
	});

	it("em velocidade para antes do pico de aderência dianteiro; manobrando usa o esterço todo", () => {
		const { input, run } = setup();
		input.steer = -1;
		const peak = peakSlip(DEFINITION.tire.lateral);
		expect(run(120, 30).steeringAngle).toBeGreaterThan(0.3 * peak);
		expect(run(120, 30).steeringAngle).toBeLessThan(peak);
		expect(run(120, 3).steeringAngle).toBe(CONFIG.maxSteerVal);
	});

	it("o limite acompanha a derrapagem: contraesterço com toda a aderência, e virar para dentro dela não agrava", () => {
		const control = new VehicleControl(DEFINITION, createVehicleState());
		const slide = -0.3; // eixo dianteiro andando para a direita do nariz (rad): traseira saindo numa curva à esquerda
		const hold = (steer: number) => {
			for (let i = 0; i < 120; i++) control.step(inputOf({ steer }), 25, DT, 25, 3000, slide);
			return control.commands.steeringAngle;
		};
		expect(gripBeyond(slide, hold(1))).toBeCloseTo(0.98, 3);
		expect(hold(-1)).toBe(0);
	});

	it("contraesterço automático: solto, o volante vai para onde o eixo dianteiro anda; para dentro, abre o ângulo", () => {
		const control = new VehicleControl(DEFINITION, createVehicleState());
		const tuning = { strength: 1, speed: 1, authority: 1 };
		control.counterSteer = tuning;
		const peak = peakSlip(DEFINITION.tire.lateral);
		const hold = (steer: number, front: number, rear: number, speed = 25) => {
			for (let i = 0; i < 120; i++) control.step(inputOf({ steer }), speed, DT, speed, 3000, front, rear);
			return control.commands;
		};
		// traseira saindo numa curva à esquerda
		expect(hold(0, -0.3, -0.4).steeringAngle).toBeCloseTo(-0.3, 10);
		expect(control.commands.selfSteering).toBeCloseTo(-0.3, 10);
		expect(hold(-1, -0.3, -0.4).steeringAngle).toBeCloseTo(-0.3 + 0.1 * peak, 10);
		// perto do batente não há volante para segurar mais ângulo
		expect(hold(-1, -0.4, -0.5).steeringAngle).toBeCloseTo(-0.4, 10);
		// contraesterçar junto não soma
		expect(hold(1, -0.3, -0.4).steeringAngle).toBeCloseTo(-0.3, 10);
		// sem escorregar, quase parado ou de ré, o volante é só do motorista
		expect(hold(0, -0.1, -0.9 * peak).steeringAngle).toBe(0);
		expect(hold(0, -0.3, -0.4, 3).steeringAngle).toBe(0);
		expect(control.commands.selfSteering).toBe(0);
		// com metade da intensidade ele vai até a metade, e nada disso é pedido do motorista
		tuning.strength = 0.5;
		expect(hold(0, -0.3, -0.4).steeringAngle).toBeCloseTo(-0.15, 10);
		expect(control.commands.selfSteering).toBeCloseTo(-0.15, 10);
	});

	it("a rapidez multiplica a velocidade do giro automático", () => {
		const control = new VehicleControl(DEFINITION, createVehicleState());
		control.counterSteer = { strength: 1, speed: 1.5, authority: 1 };
		control.step(createInputFrame(), 25, DT, 25, 3000, -0.3, -0.4);
		expect(control.commands.steeringAngle).toBeCloseTo(-1.5 * SELF_STEER_SPEED * DT, 10);
	});

	it("no fim da derrapagem, quem ainda contraesterça recebe o volante de volta aos poucos", () => {
		const control = new VehicleControl(DEFINITION, createVehicleState());
		control.counterSteer = { strength: 1, speed: 1, authority: 1 };
		const input = inputOf({ steer: 1 });
		for (let i = 0; i < 60; i++) control.step(input, 25, DT, 25, 3000, -0.2, -0.4);
		control.step(input, 25, DT, 25, 3000, -0.2, -0.05);
		const peak = peakSlip(DEFINITION.tire.lateral);
		expect(control.commands.steeringAngle).toBeGreaterThan(-0.2 - 0.1 * peak);
		for (let i = 0; i < 60; i++) control.step(input, 25, DT, 25, 3000, -0.2, -0.05);
		expect(gripBeyond(-0.2, control.commands.steeringAngle)).toBeCloseTo(0.98, 3);
	});

	it("volta ao centro sem passar do zero", () => {
		const { state, input, run } = setup();
		input.steer = -1;
		run(60);
		input.steer = 0;

		expect(run(6).steeringAngle).toBeCloseTo(CONFIG.maxSteerVal - 1.5 * CONFIG.steerReturn * 6 * DT, 10);
		expect(run(60).steeringAngle).toBe(0);
		expect(state.steeringAngle).toBe(0);
	});
});

describe("VehicleControl — motor e freio", () => {
	it("acelerador proporcional ao motor; boost multiplica o torque e volta a 1 ao soltar", () => {
		const control = new VehicleControl(DEFINITION, createVehicleState(POWERTRAIN.idleRpm));
		const speed = 10; // m/s, 1ª marcha
		const rpm = (speed / WHEEL_RADIUS) * control.powertrain.overallRatio(1) * (60 / (2 * Math.PI));

		const half = control.step(inputOf({ throttle: 0.5 }), speed, DT, speed, rpm);
		expect(half.throttle).toBe(0.5);
		expect(half.gearRatio).toBe(control.powertrain.overallRatio(1));
		expect(half.torqueMultiplier).toBe(1);
		expect(control.step(inputOf({ throttle: 1, boost: true }), speed, DT, speed, rpm).torqueMultiplier).toBe(
			POWERTRAIN.boostTorqueMultiplier,
		);
		expect(control.step(inputOf({ throttle: 1 }), speed, DT, speed, rpm).torqueMultiplier).toBe(1);
	});

	it("freio quase parado e sem acelerador engata a ré", () => {
		const state = createVehicleState(POWERTRAIN.idleRpm);
		const control = new VehicleControl(DEFINITION, state);

		const stopped = control.step(inputOf({ brake: 1 }), 1.9, DT);
		expect(state.gear).toBe(REVERSE_GEAR);
		expect(stopped.gearRatio).toBeLessThan(0);
		expect(stopped.throttle).toBe(1);
		expect(stopped.frontBrakeTorque).toBe(CONFIG.rollingResistanceTorque);
		expect(stopped.rearBrakeTorque).toBe(CONFIG.rollingResistanceTorque);

		// já em ré (velocidade negativa) continua acelerando para trás, proporcional ao pedal
		expect(control.step(inputOf({ brake: 0.5 }), -5, DT, -5).throttle).toBe(0.5);

		// acelerador volta para a 1ª
		const forward = control.step(inputOf({ throttle: 1 }), -1, DT, -1);
		expect(forward.gearRatio).toBeGreaterThan(0);
		expect(forward.throttle).toBe(1);
		expect(state.gear).toBe(1);
	});

	it("freio em movimento freia, sem ré", () => {
		const control = new VehicleControl(DEFINITION, createVehicleState());

		const moving = control.step(inputOf({ brake: 1 }), 2, DT);
		expect(moving.throttle).toBe(0);
		expect(moving.gearRatio).toBeGreaterThan(0);
		expect(moving.frontBrakeTorque).toBe(CONFIG.brakeTorque.front + CONFIG.rollingResistanceTorque);
		expect(moving.rearBrakeTorque).toBe(CONFIG.brakeTorque.rear + CONFIG.rollingResistanceTorque);

		// acelerador junto com freio também não engata a ré
		const both = control.step(inputOf({ throttle: 1, brake: 1 }), 0, DT);
		expect(both.throttle).toBe(1);
		expect(both.gearRatio).toBeGreaterThan(0);
		expect(both.frontBrakeTorque).toBe(CONFIG.brakeTorque.front + CONFIG.rollingResistanceTorque);
	});

	it("sem acelerador nem freio aplica a resistência ao rolamento", () => {
		const control = new VehicleControl(DEFINITION, createVehicleState());

		const idle = control.step(createInputFrame(), 15, DT);
		expect(idle.throttle).toBe(0);
		expect(idle.frontBrakeTorque).toBe(CONFIG.rollingResistanceTorque);
		expect(idle.rearBrakeTorque).toBe(CONFIG.rollingResistanceTorque);
		expect(idle.handbrakeTorque).toBe(0);
	});

	it("sem a ajuda, o volante vai até o batente mesmo em velocidade", () => {
		const control = new VehicleControl(DEFINITION, createVehicleState());
		control.steeringHelp = false;
		for (let i = 0; i < 180; i++) control.step(inputOf({ steer: -1 }), 30, DT);
		expect(control.commands.steeringAngle).toBe(CONFIG.maxSteerVal);
	});

	it("freio de mão independe do freio", () => {
		const control = new VehicleControl(DEFINITION, createVehicleState());

		const handbrake = control.step(inputOf({ throttle: 1, handbrake: true }), 15, DT);
		expect(handbrake.handbrakeTorque).toBe(CONFIG.handbrakeTorque);
		expect(handbrake.frontBrakeTorque).toBe(CONFIG.rollingResistanceTorque);
		expect(handbrake.rearBrakeTorque).toBe(CONFIG.rollingResistanceTorque);
	});

	it("embreagem: aberta parada sem acelerador, fecha com a rotação do motor na arrancada e com a da entrada rodando", () => {
		const state = createVehicleState(POWERTRAIN.idleRpm);
		const control = new VehicleControl(DEFINITION, state);
		const clutch = POWERTRAIN.clutch;
		const speedAtInputRpm = (rpm: number) =>
			((rpm / (60 / (2 * Math.PI))) * WHEEL_RADIUS) / control.powertrain.overallRatio(1);

		expect(control.step(createInputFrame(), 0, DT, 0, POWERTRAIN.idleRpm).clutchTorque).toBe(0);
		const middleRpm = (clutch.engagementStartRpm + clutch.engagementRpm) / 2;
		expect(control.step(inputOf({ throttle: 1 }), 0, DT, 0, middleRpm).clutchTorque).toBeCloseTo(
			clutch.maxTorque / 2,
			6,
		);
		const rolling = speedAtInputRpm(clutch.engagementRpm);
		expect(control.step(createInputFrame(), rolling, DT, rolling, POWERTRAIN.idleRpm).clutchTorque).toBeCloseTo(
			clutch.maxTorque,
			6,
		);
	});

	it("troca de marcha: embreagem volta a fechar ao longo da troca; acelerador cortado com o motor acima da rotação nova", () => {
		const state = createVehicleState(POWERTRAIN.idleRpm);
		const control = new VehicleControl(DEFINITION, state);
		const rpmPerSpeed = (gear: number) =>
			(control.powertrain.overallRatio(gear) * (60 / (2 * Math.PI))) / WHEEL_RADIUS;
		const speed = (POWERTRAIN.upshiftRpm + 10) / rpmPerSpeed(1);

		const start = control.step(inputOf({ throttle: 1 }), speed, DT, speed, POWERTRAIN.upshiftRpm + 10);
		expect(state.gear).toBe(2);
		expect(start.clutchTorque).toBe(0);
		expect(start.throttle).toBe(0);
		const synchronized = control.step(inputOf({ throttle: 1 }), speed, DT, speed, speed * rpmPerSpeed(2) - 1);
		expect(synchronized.throttle).toBe(1);
		expect(synchronized.clutchTorque).toBeGreaterThan(0);
		expect(synchronized.clutchTorque).toBeLessThan(POWERTRAIN.clutch.maxTorque);
	});

	it("ponto morto: relação 0 e embreagem aberta até acelerar", () => {
		const state = createVehicleState(POWERTRAIN.idleRpm);
		const control = new VehicleControl(DEFINITION, state);
		state.gear = NEUTRAL_GEAR;

		const neutral = control.step(createInputFrame(), 20, DT, 20, 3000);
		expect(neutral.gearRatio).toBe(0);
		expect(neutral.clutchTorque).toBe(0);
		expect(state.gear).toBe(NEUTRAL_GEAR);
		control.step(inputOf({ throttle: 1 }), 20, DT, 20, 3000);
		expect(state.gear).toBeGreaterThan(1);
	});
});

describe("VehicleControl — estado por instância", () => {
	it("duas instâncias com a mesma definição não compartilham estado", () => {
		const a = setup();
		const b = new VehicleControl(DEFINITION, createVehicleState());
		a.input.steer = -1;
		a.run(30, 12);

		expect(a.state.steeringAngle).toBeGreaterThan(0);
		expect(a.state.forwardSpeed).toBe(12);
		expect(b.step(createInputFrame(), 0, DT).steeringAngle).toBe(0);
	});
});

describe("VehicleControl — pedal de freio", () => {
	it("informa o pedal aplicado andando para a frente e 0 quando ele acelera a ré", () => {
		const { input, run } = setup();
		input.brake = 0.6;
		expect(run(1, 20).brake).toBe(0.6);
		expect(run(1, 0).brake).toBe(0);
		input.brake = 0;
		expect(run(1, 20).brake).toBe(0);
	});
});
