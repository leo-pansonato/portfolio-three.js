import { exp } from "../core/math";
/** Temperatura do ar e do asfalto (°C) */
const AMBIENT = 25;
/** Pneu já rodado, como num carro em uso (°C) */
const WARM_TIRE = 55;
/** Acima desta temperatura os óleos e a borracha da superfície vaporizam: é a fumaça branca (°C) */
export const VAPOR_TEMPERATURE = 200;
/** A superfície não passa daqui: o calor que sobra vai todo para o vapor (°C) */
const MAX_TEMPERATURE = 320;

/** Pele que esquenta enquanto a borracha desliza: 0,3 mm de profundidade, 1.150 kg/m³ e 1.900 J/(kg·K) (J/(m²·K)) */
const SKIN_HEAT_CAPACITY = 0.0003 * 1150 * 1900;
/** Massa da banda que troca calor com a pele, em múltiplos da capacidade dela */
const TREAD_RATIO = 12;
/** Quanto o asfalto absorve mais calor que a borracha na mesma condição (razão de efusividade térmica) */
const ROAD_EFFUSIVITY = 1.6;
/** Limites da parte do calor que fica na borracha */
const RUBBER_SHARE = [0.12, 0.8] as const;
/** Condução da pele para a banda e da banda para o ar (1/s) */
const SKIN_COOLING = 0.7;
const TREAD_COOLING = 0.02;
/** Fração do calor acima da vaporização que sai como vapor (1/s) */
const VAPOR_RATE = 1;

/** Comprimento do contato (m) e tempo em que o giro espalha o calor pela banda (s) */
const PATCH_LENGTH = 0.12;
const SPREAD_TIME = 0.2;

/**
 * Calor na superfície de um pneu que desliza. O atrito aquece uma pele fina: girando, a volta inteira; com a roda
 * travada, só o trecho em contato, que por isso fumega quase na hora. A pele esfria para a banda, que esfria para o
 * ar, então um pneu recém-castigado volta a fumegar mais cedo. Não altera a aderência.
 *
 * O calor se divide entre pneu e piso conforme cada um traz superfície fria ao contato: queimando parado, o piso é
 * sempre o mesmo e a borracha leva quase tudo; com a roda travada, o asfalto novo leva quase tudo.
 */
export default class TireHeat {
	/** Temperatura da pele em contato (°C) */
	surface = WARM_TIRE;
	/** Potência que sai como vapor (W): a fumaça */
	vaporPower = 0;

	private tread = WARM_TIRE;
	/** Fração da volta que está quente (0–1) */
	private share = 1;
	private readonly circumference: number;
	private readonly fullCapacity: number;

	/** Raio da roda e largura da banda (m) */
	constructor(radius: number, width: number) {
		this.circumference = 2 * Math.PI * radius;
		this.fullCapacity = SKIN_HEAT_CAPACITY * this.circumference * width;
	}

	/**
	 * @param frictionPower força do pneu × velocidade de deslize (W)
	 * @param treadSpeed módulo de ω·r (m/s)
	 * @param groundSpeed velocidade do contato sobre o piso (m/s)
	 * @param dt passo de física (s)
	 */
	step(frictionPower: number, treadSpeed: number, groundSpeed: number, dt: number): void {
		const share = Math.min(1, (PATCH_LENGTH + treadSpeed * SPREAD_TIME) / this.circumference);
		// a parte fria da volta entra em contato e dilui o calor
		if (share > this.share) this.surface = this.tread + ((this.surface - this.tread) * this.share) / share;
		this.share = share;

		const renewal = Math.sqrt(treadSpeed);
		const split = renewal / (renewal + ROAD_EFFUSIVITY * Math.sqrt(groundSpeed) + 1e-6);
		const rubber = Math.min(RUBBER_SHARE[1], Math.max(RUBBER_SHARE[0], split));

		const capacity = this.fullCapacity * share;
		const cooling = (this.surface - this.tread) * (1 - exp(-SKIN_COOLING * dt));
		this.surface += (rubber * frictionPower * dt) / capacity - cooling;
		this.tread += (cooling * share) / TREAD_RATIO - (this.tread - AMBIENT) * TREAD_COOLING * dt;

		let vapor = Math.max(0, this.surface - VAPOR_TEMPERATURE) * (1 - exp(-VAPOR_RATE * dt));
		vapor = Math.max(vapor, this.surface - MAX_TEMPERATURE);
		this.surface -= vapor;
		this.vaporPower = (vapor * capacity) / dt;
	}
}
