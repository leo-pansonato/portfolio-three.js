import { VehiclePowertrainConfig } from "../../data/vehicles/types";
import Engine, { RAD_PER_SECOND_TO_RPM } from "../Engine";

/** Tempo em que o motor leva as rodas de volta ao escorregamento alvo (s) */
const RESPONSE_TIME = 0.08;
/** Velocidade de deslize sempre permitida, para arrancar (m/s) */
const MIN_SLIP_SPEED = 0.7;
/** O acelerador volta inteiro neste tempo (s) */
const RECOVERY_TIME = 0.2;
/** Diferença de rotação entre motor e roda acima da qual a embreagem está patinando (rpm) */
const CLUTCH_SLIP_RPM = 150;
/** Mesmo com o pneu todo na curva, parte do escorregamento continua permitida */
const MAX_LATERAL_USE = 0.8;
/** O corte só conta como tração agindo a partir desta fração */
const ACTIVE_CUT = 0.05;

/** O que o controle de tração mede nas rodas motrizes */
export interface DrivenAxles {
	/** Velocidade angular (rad/s): meio-termo entre a média e a roda mais rápida */
	angularVelocity: number;
	/** Velocidade média do contato ao longo das rodas (m/s) */
	contactSpeed: number;
	/** Soma do torque que os pneus transmitem ao piso (N·m) */
	tireTorque: number;
	/** Soma do torque de freio e de rolamento nas motrizes (N·m) */
	brakeTorque: number;
	/** Maior uso lateral do pneu: ângulo de deriva sobre o do pico (adimensional) */
	lateralUse: number;
	/** Rotação do motor (rpm) */
	engineRpm: number;
	/** Aceleração do carro no sentido da marcha engatada, nunca negativa (m/s²) */
	acceleration: number;
	/** Relação total entre motor e rodas (adimensional) */
	gearRatio: number;
	/** Multiplicador do torque do motor (adimensional) */
	torqueMultiplier: number;
}

/**
 * Controle de tração pelo motor: quando as motrizes passam do escorregamento alvo, limita o acelerador ao torque que
 * os pneus transmitem, corrigido pelo que falta para voltar ao alvo.
 */
export default class TractionControl {
	private readonly engine: Engine;
	/** Torque que a embreagem pode passar (N·m, no motor): patinando, é ela que dosa a força nas rodas */
	clutchLimit = Infinity;
	private cap = 1;
	private cut = 0;

	constructor(
		private readonly powertrain: Readonly<VehiclePowertrainConfig>,
		private readonly radius: number,
		/** Soma da inércia das rodas motrizes (kg·m²) */
		private readonly wheelsInertia: number,
		/** Escorregamento do pico de aderência (adimensional) */
		private readonly peakSlipRatio: number,
	) {
		this.engine = new Engine(powertrain);
	}

	get active(): boolean {
		return this.cut > ACTIVE_CUT;
	}

	/**
	 * Acelerador permitido (0–1)
	 * @param slip escorregamento alvo, em frações do pico
	 */
	limit(throttle: number, axles: Readonly<DrivenAxles>, slip: number, dt: number): number {
		const ratio = Math.abs(axles.gearRatio);
		if (throttle <= 0 || ratio === 0) {
			this.reset();
			return throttle;
		}
		const lateral = Math.min(MAX_LATERAL_USE, axles.lateralUse / slip);
		const allowance = slip * this.peakSlipRatio * Math.sqrt(1 - lateral * lateral) * Math.abs(axles.contactSpeed);
		const target = (Math.abs(axles.contactSpeed) + Math.max(MIN_SLIP_SPEED, allowance)) / this.radius;
		const speed = Math.abs(axles.angularVelocity);

		this.cap = Math.min(1, this.cap + dt / RECOVERY_TIME);
		this.clutchLimit = Infinity;
		if (speed > target || this.cap < 1) {
			const { engineInertia, efficiency, clutch } = this.powertrain;
			const clutchSlipping =
				clutch !== undefined && axles.engineRpm > speed * ratio * RAD_PER_SECOND_TO_RPM + CLUTCH_SLIP_RPM;
			const inertia = this.wheelsInertia + (clutchSlipping ? 0 : engineInertia * ratio * ratio);
			// o que o pneu transmite, o que acelera as rodas e o motor junto com o carro e a correção do deslize
			const spin = axles.acceleration / this.radius + (target - speed) / RESPONSE_TIME;
			const torque =
				Math.max(0, Math.abs(axles.tireTorque) + axles.brakeTorque + inertia * spin) / (ratio * efficiency);
			const full = this.engine.fullLoadTorque(axles.engineRpm) * axles.torqueMultiplier;
			const friction = this.engine.frictionTorque(axles.engineRpm);
			// arrancando, o motor sobe até a rotação de acoplamento e a embreagem dosa sozinha
			if (!clutchSlipping || axles.engineRpm > clutch.engagementRpm) {
				this.cap = Math.min(this.cap, (torque + friction) / (full + friction));
			}
			this.clutchLimit = torque;
		}
		const allowed = Math.min(throttle, this.cap);
		this.cut = 1 - allowed / throttle;
		return allowed;
	}

	reset(): void {
		this.cap = 1;
		this.cut = 0;
		this.clutchLimit = Infinity;
	}
}
