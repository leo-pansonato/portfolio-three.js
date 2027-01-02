import { VehicleDefinition, VehicleDrivingConfig } from "../data/vehicles/types";
import { InputFrame } from "../input/InputFrame";
import { CounterSteerSettings, SELF_STEER_SPEED, slideAmount } from "./assists/counterSteer";
import { DrivelineCommands } from "./Driveline";
import Powertrain, { PowertrainRequest } from "./Powertrain";
import SteeringResponse from "./SteeringResponse";
import { peakSlip } from "./Tire";
import { VehicleState } from "./VehicleState";

/**
 * Velocidades entre as quais o volante passa a respeitar a aderência dianteira (m/s): manobrando, vale o esterço todo
 */
const STEER_LIMIT_SPEED = [4, 10] as const;
const STEER_LIMIT_RANGE = STEER_LIMIT_SPEED[1] - STEER_LIMIT_SPEED[0];

/** Tempo para o contraesterço automático devolver o volante a quem ainda contraesterça (s) */
const HANDOVER_TIME = 0.3;
/** Parte do esterço máximo em que virar para dentro da derrapagem deixa de abrir o ângulo */
const HOLD_LIMIT = 2 / 3;

/** Saída do controle para a física do veículo: esterço, freios e comandos do trem de força */
export interface VehicleCommands extends DrivelineCommands {
	/** Esterço das rodas dianteiras (rad; positivo vira à esquerda) */
	steeringAngle: number;
	/** Parte do esterço que veio do contraesterço automático, e não do motorista (rad) */
	selfSteering: number;
	/** Pedal de freio aplicado (0–1); 0 quando ele está sendo usado como acelerador da ré */
	brake: number;
	/** Torque de freio por roda dianteira (N·m) */
	frontBrakeTorque: number;
	/** Torque de freio por roda traseira (N·m) */
	rearBrakeTorque: number;
	/** Torque do freio de mão por roda traseira (N·m) */
	handbrakeTorque: number;
	/** Torque de freio em cada roda (N·m; 0/1 dianteiras, 2/3 traseiras): o pedido do motorista, que as assistências corrigem */
	wheelBrakeTorques: number[];
}

/**
 * Converte o InputFrame em comandos, a cada passo de física (dt fixo):
 * comando, rampa e retorno do volante, trem de força (Powertrain), freio, ré, freio de mão, boost e resistência ao rolamento.
 * Altera apenas o VehicleState recebido; sem THREE nem DOM.
 */
export default class VehicleControl {
	readonly commands: VehicleCommands = {
		steeringAngle: 0,
		selfSteering: 0,
		brake: 0,
		frontBrakeTorque: 0,
		rearBrakeTorque: 0,
		handbrakeTorque: 0,
		wheelBrakeTorques: [0, 0, 0, 0],
		throttle: 0,
		torqueMultiplier: 1,
		gearRatio: 0,
		clutchTorque: 0,
		converterCoupling: 0,
	};
	readonly powertrain: Powertrain;
	readonly steering: SteeringResponse;
	/** O volante para no limite de aderência das dianteiras; false = segue o comando até o batente */
	steeringHelp = true;
	/** Contraesterço automático; null = desligado */
	counterSteer: Readonly<CounterSteerSettings> | null = null;

	/** Ângulo de deriva do pico de aderência lateral (rad) */
	private readonly peakSlipAngle: number;
	/** Peso do contraesterço automático no último passo (0–1) */
	private slide = 0;
	private readonly config: VehicleDrivingConfig;
	private readonly powertrainRequest: PowertrainRequest = { throttle: 0, reverse: false, boost: false };

	constructor(
		definition: Readonly<VehicleDefinition>,
		private readonly state: VehicleState,
	) {
		this.config = definition.configs;
		this.peakSlipAngle = peakSlip(definition.tire.lateral);
		this.steering = new SteeringResponse(definition);
		this.powertrain = new Powertrain(definition.powertrain, definition.physics.wheelRadius, state);
	}

	/**
	 * @param forwardSpeed velocidade ao longo da frente do chassi (m/s)
	 * @param dt passo de física (s)
	 * @param drivelineSpeed velocidade da saída do câmbio em unidades de banda de rodagem ω·r (m/s), para a embreagem
	 * @param engineRpm rotação do motor no início do passo (rpm), do trem de força
	 * @param frontTravelAngle direção em que o eixo dianteiro anda (rad; positiva à esquerda)
	 * @param rearTravelAngle o mesmo, do eixo traseiro
	 */
	step(
		input: InputFrame,
		forwardSpeed: number,
		dt: number,
		drivelineSpeed: number = forwardSpeed,
		engineRpm: number = this.state.engineRpm,
		frontTravelAngle: number = 0,
		rearTravelAngle: number = 0,
	): VehicleCommands {
		this.state.forwardSpeed = forwardSpeed;
		this.state.engineRpm = engineRpm;
		this.updateSteering(input, dt, frontTravelAngle, rearTravelAngle);
		this.updateDriving(input, dt, drivelineSpeed);
		return this.commands;
	}

	/**
	 * Rampa do volante até o ângulo que o comando pede (SteeringResponse). Com a ajuda ligada, em velocidade o alvo para no pico de aderência das dianteiras,
	 * medido a partir de para onde o eixo anda: como um motorista, não vira além do ponto em que o pneu só arrasta. O
	 * contraesterço continua livre, porque o limite acompanha a derrapagem. Com a traseira escorregando, o
	 * contraesterço automático troca o centro do volante pela direção em que o eixo dianteiro anda.
	 */
	private updateSteering(
		input: InputFrame,
		timeStep: number,
		frontTravelAngle: number,
		rearTravelAngle: number,
	): void {
		const config = this.config;
		const state = this.state;
		// no controlador, ângulo positivo (em torno de +Y) vira à esquerda
		const steerInput = this.steering.filter(-input.steer, input.steerBy, state.forwardSpeed, timeStep);
		// manobrando, o comando é o ângulo; em velocidade, uma parte da aderência
		const free = 1 - Math.min(1, Math.max(0, (state.forwardSpeed - STEER_LIMIT_SPEED[0]) / STEER_LIMIT_RANGE));
		const wanted = this.steering.angle(steerInput, state.forwardSpeed, frontTravelAngle, !this.steeringHelp);
		let targetSteering = wanted + free * (steerInput * config.maxSteerVal - wanted);
		if (this.steeringHelp) {
			const margin = this.peakSlipAngle + free * config.maxSteerVal;
			targetSteering = Math.min(
				Math.max(0, frontTravelAngle + margin),
				Math.max(Math.min(0, frontTravelAngle - margin), targetSteering),
			);
		}

		// resposta do volante cai com a velocidade e o retorno acelera
		const speedFactor = Math.min(Math.abs(state.forwardSpeed) / 100, 1);
		const wheelRate = this.steering.wheelRate(input.steerBy);
		let effectiveSteerSpeed = wheelRate * config.steerSpeed * (1 - speedFactor * 0.5);
		let effectiveReturnSpeed = wheelRate * config.steerReturn * (1 + speedFactor * 0.5);

		const requested = targetSteering;
		let slide = 0;
		if (this.counterSteer) {
			const { strength, speed, authority } = this.counterSteer;
			slide = slideAmount(rearTravelAngle, state.forwardSpeed, this.peakSlipAngle);
			// quem ainda contraesterça recebe o volante de volta aos poucos: de uma vez, seria um puxão a mais
			if (steerInput * frontTravelAngle > 0) slide = Math.max(slide, this.slide - timeStep / HANDOVER_TIME);
			// só para o lado da derrapagem
			const travel = frontTravelAngle * rearTravelAngle > 0 ? frontTravelAngle : 0;
			// virar para dentro mantém o drift, cada vez menos perto do batente, onde não sobra volante para segurá-lo;
			// para fora o volante já vai sozinho, e somar o comando jogaria o carro para o outro lado
			const inward = steerInput * travel > 0 ? 0 : steerInput;
			const slack = Math.max(0, 1 - Math.abs(travel) / (HOLD_LIMIT * config.maxSteerVal));
			const drift = travel + inward * authority * slack * this.peakSlipAngle;
			const share = strength * slide;
			targetSteering += share * (Math.min(config.maxSteerVal, Math.max(-config.maxSteerVal, drift)) - requested);
			const selfSpeed = SELF_STEER_SPEED * speed;
			effectiveSteerSpeed += share * (selfSpeed - effectiveSteerSpeed);
			effectiveReturnSpeed += share * (selfSpeed - effectiveReturnSpeed);
		}
		this.slide = slide;

		if (targetSteering !== 0) {
			if (state.steeringAngle < targetSteering) {
				state.steeringAngle += effectiveSteerSpeed * timeStep;
				if (state.steeringAngle > targetSteering) {
					state.steeringAngle = targetSteering;
				}
			} else if (state.steeringAngle > targetSteering) {
				state.steeringAngle -= effectiveSteerSpeed * timeStep;
				if (state.steeringAngle < targetSteering) {
					state.steeringAngle = targetSteering;
				}
			}
		} else {
			// retorno automático ao centro
			if (Math.abs(state.steeringAngle) < effectiveReturnSpeed * timeStep) {
				state.steeringAngle = 0;
			} else if (state.steeringAngle > 0) {
				state.steeringAngle -= effectiveReturnSpeed * timeStep;
			} else if (state.steeringAngle < 0) {
				state.steeringAngle += effectiveReturnSpeed * timeStep;
			}
		}

		this.commands.steeringAngle = state.steeringAngle;
		this.commands.selfSteering = slide * (state.steeringAngle - requested);
	}

	private updateDriving(input: InputFrame, dt: number, drivelineSpeed: number): void {
		const config = this.config;
		const isAlmostStopped = this.state.forwardSpeed < 2.0;
		const throttleValue = input.throttle;
		const brakeValue = input.brake;
		const request = this.powertrainRequest;

		let frontBrakeTorque = config.rollingResistanceTorque;
		let rearBrakeTorque = config.rollingResistanceTorque;
		let handbrakeTorque = 0;

		const reversing = brakeValue > 0 && isAlmostStopped && throttleValue === 0;

		request.boost = input.boost;
		if (throttleValue > 0) {
			request.throttle = throttleValue;
			request.reverse = false;
		} else if (reversing) {
			request.throttle = brakeValue;
			request.reverse = true;
		} else {
			request.throttle = 0;
		}

		if (brakeValue > 0 && !reversing) {
			frontBrakeTorque += config.brakeTorque.front * brakeValue;
			rearBrakeTorque += config.brakeTorque.rear * brakeValue;
		}

		if (input.handbrake) {
			handbrakeTorque = config.handbrakeTorque;
		}

		this.powertrain.step(request, this.state.forwardSpeed, dt, drivelineSpeed, this.commands);

		this.commands.brake = reversing ? 0 : brakeValue;
		this.commands.frontBrakeTorque = frontBrakeTorque;
		this.commands.rearBrakeTorque = rearBrakeTorque;
		this.commands.handbrakeTorque = handbrakeTorque;
		const torques = this.commands.wheelBrakeTorques;
		torques[0] = torques[1] = frontBrakeTorque;
		torques[2] = torques[3] = Math.max(rearBrakeTorque, handbrakeTorque);
	}
}
