import { exp } from "../core/math";

/** Temperatura do ar (°C) */
const AMBIENT = 25;
/** Resfriamento do disco parado (1/s) e por velocidade do carro (1/m): cerca de 4 min a 100 km/h para cair a um terço */
const STILL_COOLING = 0.0015;
const AIRFLOW_COOLING = 0.0001;
/** Faixa em que a pastilha perde força, a partir da temperatura de início (°C), e o que resta no fim dela (0–1) */
const FADE_RANGE = 300;
const FADED_FORCE = 0.5;

/**
 * Temperatura do disco de uma roda. Toda a energia da frenagem vira calor nele, que esfria com o ar. Uma freada não
 * chega perto do limite; várias seguidas de alta velocidade chegam, e a pastilha passa a segurar menos.
 */
export default class BrakeHeat {
	/** Temperatura do disco (°C) */
	temperature = AMBIENT;

	/**
	 * @param heatCapacity energia que esquenta o disco em um grau (J/K)
	 * @param fadeTemperature a pastilha começa a perder força (°C)
	 */
	constructor(
		private readonly heatCapacity: number,
		private readonly fadeTemperature: number,
	) {}

	/** Parte do torque pedido que o freio entrega (0–1); exatamente 1 abaixo da temperatura de início */
	get force(): number {
		const excess = (this.temperature - this.fadeTemperature) / FADE_RANGE;
		return excess <= 0 ? 1 : 1 - (1 - FADED_FORCE) * Math.min(1, excess);
	}

	/** Esquenta o disco pelo menos até a pastilha só entregar esta parte da força (0,5–1) */
	warmTo(force: number): void {
		const temperature = this.fadeTemperature + (FADE_RANGE * (1 - force)) / (1 - FADED_FORCE);
		this.temperature = Math.max(this.temperature, temperature);
	}

	/**
	 * @param power torque do freio × velocidade da roda (W, ≥ 0)
	 * @param speed velocidade do carro (m/s, ≥ 0)
	 * @param dt passo de física (s)
	 */
	step(power: number, speed: number, dt: number): void {
		const rate = STILL_COOLING + AIRFLOW_COOLING * speed;
		this.temperature = AMBIENT + (this.temperature - AMBIENT) * exp(-rate * dt) + (power * dt) / this.heatCapacity;
	}
}
