import { cos, sin } from "../../core/math";
import { VehicleDefinition } from "../../data/vehicles/types";
import { peakSlip } from "../Tire";
import { VehicleCommands } from "../VehicleControl";
import { STANDARD_GRAVITY, VehicleTelemetry } from "../VehicleTelemetry";
import AntiLockBrakes, { BrakedWheel } from "./AntiLockBrakes";
import StabilityControl from "./StabilityControl";
import TractionControl, { DrivenAxles } from "./TractionControl";

/** Modo da estabilidade: o de rua, o esportivo do carro ou desligado */
export type StabilityLevel = "normal" | "sport" | "off";

/** Ordem do botão do carro real: cada toque libera mais, e o seguinte liga de novo */
export const NEXT_STABILITY: Readonly<Record<StabilityLevel, StabilityLevel>> = {
	normal: "sport",
	sport: "off",
	off: "normal",
};

/** Escolhas da eletrônica de um carro (com o câmbio, VehicleSettings) */
export interface AssistSettings {
	abs: boolean;
	traction: boolean;
	stability: StabilityLevel;
	/** Volante para no limite de aderência das dianteiras (VehicleControl) */
	steering: boolean;
	/** Contraesterço automático na derrapagem (VehicleControl) */
	counterSteer: boolean;
}

export function createAssistSettings(): AssistSettings {
	return { abs: true, traction: true, stability: "normal", steering: true, counterSteer: true };
}

/**
 * Eletrônica do carro: entre o controle e a física, a cada passo, corrige os comandos do motorista com o que os
 * sensores mediram no passo anterior. Sem THREE nem DOM; sem alocação por passo.
 */
export default class DriverAssists {
	/** O ABS está reduzindo o freio de alguma roda */
	absActive = false;
	/** O controle de tração está cortando motor */
	tractionActive = false;
	/** O controle de estabilidade está freando rodas ou cortando motor */
	stabilityActive = false;

	/** Falso até o primeiro passo depois de reset(): ainda não há medida válida dos sensores */
	private hasReading = false;
	private readonly abs: AntiLockBrakes;
	private readonly traction: TractionControl;
	private readonly stability: StabilityControl;
	private readonly driven: readonly number[];
	private readonly peakSlipAngle: number;
	private readonly wheel: BrakedWheel = {
		angularVelocity: 0,
		contactSpeed: 0,
		longitudinalForce: 0,
		driveTorque: 0,
		surfaceDragTorque: 0,
		lateralUse: 0,
	};
	private readonly axles: DrivenAxles = {
		angularVelocity: 0,
		contactSpeed: 0,
		tireTorque: 0,
		brakeTorque: 0,
		lateralUse: 0,
		engineRpm: 0,
		acceleration: 0,
		gearRatio: 0,
		torqueMultiplier: 1,
	};

	constructor(
		private readonly definition: Readonly<VehicleDefinition>,
		/** Escolhas em vigor; trocar o objeto ou os valores vale a partir do próximo passo */
		public settings: Readonly<AssistSettings>,
	) {
		const { physics, tire, wheels, powertrain, configs } = definition;
		const traction = configs.tractionDisplacement;
		this.driven = traction === "all" ? [0, 1, 2, 3] : traction === "front" ? [0, 1] : [2, 3];
		this.peakSlipAngle = peakSlip(tire.lateral);
		const peakSlipRatio = peakSlip(tire.longitudinal);
		const { wheelRadius, wheelInertia } = physics;
		this.abs = new AntiLockBrakes(wheels.adjustments.length, wheelRadius, wheelInertia, peakSlipRatio);
		this.traction = new TractionControl(powertrain, wheelRadius, wheelInertia * this.driven.length, peakSlipRatio);
		this.stability = new StabilityControl(definition);
	}

	/** Corrige `commands` no lugar; chamar depois do controle e antes da física, com a telemetria do último passo */
	step(commands: VehicleCommands, telemetry: Readonly<VehicleTelemetry>, dt: number): void {
		if (!this.hasReading) {
			this.hasReading = true;
			return;
		}
		this.stepStability(commands, telemetry, dt);
		this.stepTraction(commands, telemetry, dt);
		this.stepBrakes(commands, telemetry, dt);
	}

	/** Esquece o que estava em curso (ao reposicionar o carro) */
	reset(): void {
		this.abs.reset();
		this.traction.reset();
		this.stability.reset();
		this.absActive = this.tractionActive = this.stabilityActive = false;
		this.hasReading = false;
	}

	/** O freio de mão suspende a estabilidade: quem o puxa andando quer soltar a traseira */
	private stepStability(commands: VehicleCommands, telemetry: Readonly<VehicleTelemetry>, dt: number): void {
		const { stability } = this.settings;
		if (stability === "off" || commands.handbrakeTorque > 0) this.stability.reset();
		else this.stability.step(telemetry, this.definition.assists.stability[stability], dt, commands.selfSteering);
		this.stabilityActive = this.stability.active;
		commands.throttle *= this.stability.throttleScale;
	}

	private stepTraction(commands: VehicleCommands, telemetry: Readonly<VehicleTelemetry>, dt: number): void {
		if (!this.settings.traction || commands.handbrakeTorque > 0) {
			this.traction.reset();
			this.tractionActive = false;
			return;
		}
		const { axles, wheel, driven } = this;
		let total = 0;
		let fastest = 0;
		axles.contactSpeed = axles.tireTorque = axles.brakeTorque = axles.lateralUse = 0;
		for (const index of driven) {
			this.readWheel(index, telemetry);
			const speed = Math.abs(wheel.angularVelocity);
			total += speed;
			fastest = Math.max(fastest, speed);
			axles.contactSpeed += wheel.contactSpeed / driven.length;
			axles.tireTorque += wheel.longitudinalForce * this.definition.physics.wheelRadius;
			axles.brakeTorque += commands.wheelBrakeTorques[index] + wheel.surfaceDragTorque;
			axles.lateralUse = Math.max(axles.lateralUse, Math.abs(wheel.lateralUse));
		}
		axles.angularVelocity = (total / driven.length + fastest) / 2;
		axles.engineRpm = telemetry.engineRpm;
		axles.acceleration = Math.max(
			0,
			telemetry.longitudinalAccelerationG * STANDARD_GRAVITY * Math.sign(commands.gearRatio),
		);
		axles.gearRatio = commands.gearRatio;
		axles.torqueMultiplier = commands.torqueMultiplier;
		const { stability } = this.settings;
		const slip = this.definition.assists.stability[stability === "off" ? "sport" : stability].tractionSlip;
		commands.throttle = this.traction.limit(commands.throttle, axles, slip, dt);
		if (this.definition.powertrain.clutch) {
			commands.clutchTorque = Math.min(commands.clutchTorque, this.traction.clutchLimit);
		}
		this.tractionActive = this.traction.active;
	}

	private stepBrakes(commands: VehicleCommands, telemetry: Readonly<VehicleTelemetry>, dt: number): void {
		const torques = commands.wheelBrakeTorques;
		this.absActive = false;
		for (let i = 0; i < torques.length; i++) {
			const extra = this.stability.brakeTorques[i];
			// o freio de mão é mecânico: não passa pelo modulador
			const pedal = commands.brake > 0 && !(i >= 2 && commands.handbrakeTorque > 0);
			const modulated = extra > 0 || (pedal && this.settings.abs);
			this.readWheel(i, telemetry);
			const allowed = this.abs.limit(i, modulated ? torques[i] + extra : 0, this.wheel, dt);
			if (!modulated) continue;
			// sem ABS, o sistema de estabilidade não alivia o pedal do motorista
			torques[i] = this.settings.abs || !pedal ? allowed : Math.max(torques[i], allowed);
			if (pedal && this.settings.abs && this.abs.isCutting(i)) this.absActive = true;
		}
		// de ré, a força dos freios gira o carro para o outro lado
		if (commands.brake <= 0 || !this.settings.abs || telemetry.forwardSpeed <= 0) return;
		this.abs.balanceSides(
			torques,
			this.stability.brakeTorques,
			commands.handbrakeTorque > 0 ? 1 : 2,
			telemetry.yawRate,
			dt,
		);
	}

	/** Velocidade do contato pela velocidade e pela guinada do chassi, como as dos sensores de um carro */
	private readWheel(index: number, telemetry: Readonly<VehicleTelemetry>): void {
		const { x, z } = this.definition.wheels.adjustments[index].position;
		const { yawRate } = telemetry;
		const source = telemetry.wheels[index];
		const forward = telemetry.forwardSpeed + yawRate * z;
		const right = telemetry.lateralSpeed - yawRate * (x - this.definition.physics.centerOfMass.x);
		const wheel = this.wheel;
		wheel.contactSpeed = forward * cos(source.steering) - right * sin(source.steering);
		wheel.angularVelocity = source.angularVelocity;
		wheel.longitudinalForce = source.longitudinalForce;
		wheel.driveTorque = source.driveTorque;
		wheel.surfaceDragTorque = source.surfaceDragTorque;
		wheel.lateralUse = source.slipAngle / this.peakSlipAngle;
	}
}
