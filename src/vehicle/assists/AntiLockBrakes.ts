/** Abaixo desta velocidade o ABS não age e a roda pode travar, como nos carros reais (m/s) */
const MIN_SPEED = 2;
/** Escorregamento alvo, em fração do pico: um pouco antes dele sobra aderência para virar */
const TARGET_SLIP = 0.95;
/** Mesmo com o pneu todo na curva, parte da aderência continua freando */
const MAX_LATERAL_USE = 0.8;
/** Fração da correção de velocidade da roda feita em um passo */
const CORRECTION = 0.6;
/** Tempo para o modulador devolver a pressão toda (s) */
const REAPPLY_TIME = 0.35;
/** O freio pedido só conta como ABS agindo se o corte passar desta fração */
const ACTIVE_CUT = 0.03;
/** Desvio de rumo (rad) em que as duas rodas do eixo freiam igual, contando o giro com esta antecipação (s) */
const SPLIT_HEADING = 0.035;
const SPLIT_YAW_LEAD = 0.3;
/** Até quantas vezes a diferença é tirada: acima de 1 o lado que segura mais freia menos, e o carro volta a ficar reto */
const SPLIT_MAX_RELIEF = 2;
/** Memória do desvio de rumo: numa curva longa ele não acumula (s) */
const SPLIT_MEMORY = 2;

/** O que o ABS mede em uma roda */
export interface BrakedWheel {
	/** Velocidade angular (rad/s) */
	angularVelocity: number;
	/** Velocidade do contato ao longo da frente da roda (m/s) */
	contactSpeed: number;
	/** Força longitudinal do pneu no último passo (N; negativa freando) */
	longitudinalForce: number;
	/** Torque que o trem de força faz na roda (N·m; positivo para a frente) */
	driveTorque: number;
	/** Torque com que o piso já segura a roda (N·m, ≥ 0) */
	surfaceDragTorque: number;
	/** Uso lateral do pneu: ângulo de deriva sobre o do pico (adimensional) */
	lateralUse: number;
}

/**
 * ABS de um canal por roda: limita o torque de freio ao que o pneu transmite mais o que leva a roda ao escorregamento
 * alvo. `balanceSides` corrige a diferença entre os lados. Soltar é imediato; devolver a pressão leva o tempo do modulador. Virando, o alvo diminui para deixar aderência
 * lateral.
 */
export default class AntiLockBrakes {
	private readonly limits: number[];
	private readonly cutting: boolean[];
	/** Desvio de rumo recente com o ABS agindo (rad; positivo para a esquerda) */
	private drift = 0;

	constructor(
		wheelCount: number,
		private readonly radius: number,
		/** Inércia da roda (kg·m²) */
		private readonly inertia: number,
		/** Escorregamento do pico de aderência (adimensional) */
		private readonly peakSlipRatio: number,
	) {
		this.limits = new Array<number>(wheelCount).fill(Infinity);
		this.cutting = new Array<boolean>(wheelCount).fill(false);
	}

	/** A roda está com o freio reduzido */
	isCutting(index: number): boolean {
		return this.cutting[index];
	}

	/** Torque de freio permitido na roda (N·m) para o pedido, no passo dt (s) */
	limit(index: number, requested: number, wheel: Readonly<BrakedWheel>, dt: number): number {
		const speed = Math.abs(wheel.contactSpeed);
		const wheelSpeed = Math.abs(wheel.angularVelocity);
		// roda mais rápida que o piso (no ar, levada pelo diferencial) não está travando
		if (requested <= 0 || speed < MIN_SPEED || wheelSpeed * this.radius > speed) {
			this.limits[index] = Infinity;
			this.cutting[index] = false;
			return requested;
		}
		const lateral = Math.min(MAX_LATERAL_USE, Math.abs(wheel.lateralUse));
		const slip = TARGET_SLIP * this.peakSlipRatio * Math.sqrt(1 - lateral * lateral);
		const target = (speed * (1 - slip)) / this.radius;
		const holding =
			Math.abs(wheel.longitudinalForce) * this.radius -
			wheel.surfaceDragTorque +
			Math.sign(wheel.contactSpeed) * wheel.driveTorque +
			(CORRECTION * this.inertia * (wheelSpeed - target)) / dt;

		const reapplied = this.limits[index] + (requested * dt) / REAPPLY_TIME;
		// só entra depois que a roda passa do alvo; daí em diante segue o limite até ele deixar de cortar
		const engaged = this.limits[index] < Infinity || wheelSpeed < target;
		const allowed = engaged ? Math.max(0, Math.min(holding, reapplied)) : Infinity;
		this.limits[index] = allowed < requested ? allowed : Infinity;
		this.cutting[index] = allowed < requested * (1 - ACTIVE_CUT);
		return Math.min(requested, allowed);
	}

	/**
	 * Com aderência diferente em cada lado, a freada gira o carro para o lado que segura mais. Como a limitação de
	 * guinada dos carros reais, quanto mais ele gira para esse lado, menos a roda dele freia além da outra do eixo.
	 * Em curva o carro gira para o lado que freia menos, e nada muda.
	 * @param torques freio de cada roda (N·m), corrigido no lugar
	 * @param extra freio da estabilidade em cada roda (N·m): a que ela freia não é aliviada
	 * @param axles eixos corrigidos, a partir do dianteiro
	 * @param yawRate giro do carro (rad/s; positivo para a esquerda)
	 */
	balanceSides(torques: number[], extra: readonly number[], axles: number, yawRate: number, dt: number): void {
		if (!this.cutting.includes(true)) {
			this.drift = 0;
			return;
		}
		this.drift += (yawRate - this.drift / SPLIT_MEMORY) * dt;
		const turned = (this.drift + SPLIT_YAW_LEAD * yawRate) / SPLIT_HEADING;
		for (let left = 0; left < 2 * axles; left += 2) {
			const difference = torques[left] - torques[left + 1];
			const stronger = difference > 0 ? left : left + 1;
			if (extra[stronger] > 0) continue;
			const relief = Math.max(0, Math.min(SPLIT_MAX_RELIEF, turned * Math.sign(difference)));
			torques[stronger] = Math.max(0, torques[stronger] - relief * Math.abs(difference));
		}
	}

	reset(): void {
		this.drift = 0;
		this.limits.fill(Infinity);
		this.cutting.fill(false);
	}
}
