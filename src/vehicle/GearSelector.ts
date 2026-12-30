import { VehiclePowertrainConfig } from "../data/vehicles/types";
import { RAD_PER_SECOND_TO_RPM } from "./Engine";
import { NEUTRAL_GEAR, REVERSE_GEAR, VehicleState } from "./VehicleState";

/** Resto de arredondamento ao descontar passos do tempo de troca (s) */
const SHIFT_TIME_EPSILON = 1e-9;

/** Relação total da caixa com o diferencial na marcha dada (adimensional; negativa em ré, 0 em ponto morto) */
export function gearRatio(config: Readonly<VehiclePowertrainConfig>, gear: number): number {
	if (gear === NEUTRAL_GEAR) return 0;
	if (gear === REVERSE_GEAR) return -config.reverseRatio * config.finalDriveRatio;
	return config.gearRatios[gear - 1] * config.finalDriveRatio;
}

/**
 * Escolhe a marcha (ADR-0003, etapa 1): pela velocidade do veículo para a frente, com histerese; andando de ré, as
 * marchas à frente ficam na 1ª. Ponto morto (marcha 0) só sai com acelerador ou ré. Altera só a marcha e o tempo de
 * troca do VehicleState recebido; sem alocação por passo.
 */
export default class GearSelector {
	constructor(
		private readonly config: Readonly<VehiclePowertrainConfig>,
		/** Raio da roda (m) */
		private readonly wheelRadius: number,
		private readonly state: VehicleState,
	) {}

	/**
	 * Avança um passo de física
	 * @param reverse engatar a ré (true) ou uma marcha à frente (false)
	 * @param throttle acelerador (0–1)
	 * @param forwardSpeed velocidade ao longo de +X local do chassi (m/s)
	 * @param dt passo de física (s)
	 */
	step(reverse: boolean, throttle: number, forwardSpeed: number, dt: number): void {
		const state = this.state;
		const shiftTimeRemaining = state.shiftTimeRemaining - dt;
		state.shiftTimeRemaining = shiftTimeRemaining > SHIFT_TIME_EPSILON ? shiftTimeRemaining : 0;
		if (reverse !== (state.gear === REVERSE_GEAR)) {
			state.gear = reverse ? REVERSE_GEAR : 1;
			state.shiftTimeRemaining = 0;
		}
		// marchas à frente pela velocidade para a frente: andando para trás conta como parado (fica na 1ª)
		const shiftSpeed = Math.max(0, forwardSpeed);
		if (state.gear === NEUTRAL_GEAR && throttle > 0) {
			state.gear = this.gearForSpeed(shiftSpeed);
			state.shiftTimeRemaining = 0;
		} else if (state.gear > 0 && state.shiftTimeRemaining === 0) {
			this.selectForwardGear(shiftSpeed);
		}
	}

	/** Rotação da entrada do câmbio na marcha dada com o veículo na velocidade dada (rpm; velocidade ≥ 0) */
	private inputRpm(vehicleSpeed: number, gear: number): number {
		return (vehicleSpeed / this.wheelRadius) * Math.abs(gearRatio(this.config, gear)) * RAD_PER_SECOND_TO_RPM;
	}

	/** Menor marcha à frente em que a rotação fica abaixo do giro de troca */
	private gearForSpeed(vehicleSpeed: number): number {
		let gear = 1;
		while (gear < this.config.gearRatios.length && this.inputRpm(vehicleSpeed, gear) >= this.config.upshiftRpm) {
			gear++;
		}
		return gear;
	}

	private selectForwardGear(vehicleSpeed: number): void {
		const config = this.config;
		const state = this.state;
		const rpm = this.inputRpm(vehicleSpeed, state.gear);
		if (state.gear < config.gearRatios.length && rpm >= config.upshiftRpm) {
			state.gear++;
			state.shiftTimeRemaining = config.shiftTime;
		} else if (state.gear > 1 && rpm < config.downshiftRpm) {
			const lowerRpm = this.inputRpm(vehicleSpeed, state.gear - 1);
			if (lowerRpm < config.upshiftRpm) {
				state.gear--;
				state.shiftTimeRemaining = config.shiftTime;
			}
		}
	}
}
