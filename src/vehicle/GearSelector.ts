import { VehiclePowertrainConfig } from "../data/vehicles/types";
import { RAD_PER_SECOND_TO_RPM } from "./Engine";
import { NEUTRAL_GEAR, REVERSE_GEAR, VehicleState } from "./VehicleState";

/** Resto de arredondamento ao descontar passos do tempo de troca (s) */
const SHIFT_TIME_EPSILON = 1e-9;
/** No automático, uma troca pedida pelo motorista vale por este tempo antes de a central voltar a reduzir (s) */
const DRIVER_HOLD_TIME = 6;
/** Depois de um pedido, nem a proteção do motor reduz: a roda que patinava volta à velocidade do carro (s) */
const SETTLE_TIME = 1;
/** Com a marcha do motorista, a central só reduz abaixo da rotação de marcha lenta vezes este fator (adimensional) */
const STALL_GUARD = 1.5;
/** E só sobe se a velocidade do carro pedir o corte de giro vezes este fator, como ao sair de uma rodada na 1ª */
const OVERSPEED_GUARD = 1.05;

/** Quem escolhe a marcha: a central, ou o motorista (semiautomático, sem pedal de embreagem) */
export type TransmissionMode = "automatic" | "manual";

/** O que a central faz sozinha em cada modo, além de proteger o motor; os giros de troca são os do carro */
const PROGRAMS: Readonly<Record<TransmissionMode, { upshifts: boolean; downshifts: boolean }>> = {
	automatic: { upshifts: true, downshifts: true },
	manual: { upshifts: false, downshifts: false },
};
export const TRANSMISSION_MODES = Object.keys(PROGRAMS) as TransmissionMode[];

/** Relação total da caixa com o diferencial na marcha dada (adimensional; negativa em ré, 0 em ponto morto) */
export function gearRatio(config: Readonly<VehiclePowertrainConfig>, gear: number): number {
	if (gear === NEUTRAL_GEAR) return 0;
	if (gear === REVERSE_GEAR) return -config.reverseRatio * config.finalDriveRatio;
	return config.gearRatios[gear - 1] * config.finalDriveRatio;
}

/**
 * Escolhe a marcha (ADR-0003, etapa 1). A central troca pela velocidade do veículo para a frente, com histerese; andando
 * de ré, as marchas à frente ficam na 1ª. Os pedidos do motorista (`request`) valem em qualquer modo e entram em fila
 * durante uma troca; é recusado o que passaria do giro de troca ou deixaria o motor abaixo da rotação mínima. Ponto
 * morto (marcha 0) só sai com acelerador ou ré. Altera só a marcha e o tempo de troca do VehicleState recebido; sem
 * alocação por passo.
 */
export default class GearSelector {
	mode: TransmissionMode = "automatic";
	/** Pedidos do motorista recusados até aqui */
	refusals = 0;

	/** Trocas pedidas e ainda não feitas (positivo sobe, negativo reduz) */
	private pending = 0;
	/** Tempo restante em que a escolha do motorista vale no automático (s) */
	private hold = 0;

	constructor(
		private readonly config: Readonly<VehiclePowertrainConfig>,
		/** Raio da roda (m) */
		private readonly wheelRadius: number,
		private readonly state: VehicleState,
	) {}

	/** Pede uma marcha acima (+1) ou abaixo (−1); vale no próximo passo ou, durante uma troca, no fim dela */
	request(direction: 1 | -1): void {
		this.pending += direction;
	}

	/**
	 * Avança um passo de física
	 * @param reverse engatar a ré (true) ou uma marcha à frente (false)
	 * @param throttle acelerador (0–1)
	 * @param forwardSpeed velocidade ao longo de +X local do chassi (m/s)
	 * @param drivelineSpeed velocidade da saída do câmbio em unidades de banda de rodagem, ω·r (m/s)
	 * @param dt passo de física (s)
	 */
	step(reverse: boolean, throttle: number, forwardSpeed: number, drivelineSpeed: number, dt: number): void {
		const state = this.state;
		this.hold = Math.max(0, this.hold - dt);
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
			// patinando ou travando as rodas, o giro que importa ao motorista é o maior dos dois
			if (!this.serveDriver(Math.max(shiftSpeed, drivelineSpeed)))
				this.selectForwardGear(shiftSpeed, drivelineSpeed);
		}
		if (state.gear <= 0) this.pending = 0;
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

	/** Atende o próximo pedido do motorista; um pedido recusado esvazia a fila */
	private serveDriver(speed: number): boolean {
		const direction = Math.sign(this.pending);
		if (direction === 0) return false;
		const gear = this.state.gear + direction;
		const rpm = gear >= 1 && gear <= this.config.gearRatios.length ? this.inputRpm(speed, gear) : NaN;
		const accepted = direction > 0 ? rpm >= this.stallGuardRpm : rpm < this.config.upshiftRpm;
		this.pending = accepted ? this.pending - direction : 0;
		if (accepted) {
			this.hold = DRIVER_HOLD_TIME;
			this.shiftTo(gear);
		} else {
			this.refusals++;
		}
		return accepted;
	}

	/** Trocas da própria central */
	private selectForwardGear(vehicleSpeed: number, drivelineSpeed: number): void {
		const config = this.config;
		const { gear } = this.state;
		const { upshifts, downshifts } = PROGRAMS[this.mode];
		const driverHolds = !downshifts || this.hold > 0;
		const upshiftRpm = upshifts ? config.upshiftRpm : config.revLimitRpm * OVERSPEED_GUARD;
		const downshiftRpm = driverHolds ? this.stallGuardRpm : config.downshiftRpm;
		const downshiftSpeed = driverHolds ? Math.max(vehicleSpeed, drivelineSpeed) : vehicleSpeed;
		if (gear < config.gearRatios.length && this.inputRpm(vehicleSpeed, gear) >= upshiftRpm) {
			this.shiftTo(gear + 1);
		} else if (
			gear > 1 &&
			this.hold <= DRIVER_HOLD_TIME - SETTLE_TIME &&
			this.inputRpm(downshiftSpeed, gear) < downshiftRpm &&
			this.inputRpm(vehicleSpeed, gear - 1) < config.upshiftRpm
		) {
			this.shiftTo(gear - 1);
		}
	}

	private get stallGuardRpm(): number {
		return this.config.idleRpm * STALL_GUARD;
	}

	private shiftTo(gear: number): void {
		this.state.gear = gear;
		this.state.shiftTimeRemaining = this.config.shiftTime;
	}
}
