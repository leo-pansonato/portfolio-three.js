import type { VehicleTelemetry } from "../vehicle/VehicleTelemetry";

/** Força de cada motor do controle (0–1) */
export interface Feel {
	/** Motor grave, das pancadas e do piso */
	strong: number;
	/** Motor fino, dos pneus e do motor */
	weak: number;
	/** Gatilho do freio */
	left: number;
	/** Gatilho do acelerador */
	right: number;
}

/** O que o carro está fazendo neste quadro */
export interface DrivingSignals {
	telemetry: Readonly<VehicleTelemetry>;
	/** Batida nova neste quadro (0–1) */
	impact: number;
	absActive: boolean;
	tractionActive: boolean;
}

/** Duração de uma batida e de uma troca de marcha na mão (s) */
const IMPACT_TIME = 0.22;
const SHIFT_TIME = 0.06;
const SHIFT_LEVEL = 0.35;
/** Escorregamento combinado em que o pneu começa a ser sentido e em que é pleno (1 = pico de aderência) */
const SLIP = { from: 1.15, full: 3 };
/** Abaixo disto o carro está parado (m/s), e a partir daqui o piso é sentido por inteiro */
const MOVING = 0.8;
const FULL_SPEED = 18;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** Traduz o carro em vibração: batida acima de tudo, depois marcha, pneus e piso */
export default class DrivingFeel {
	readonly feel: Feel = { strong: 0, weak: 0, left: 0, right: 0 };
	private impact = 0;
	private impactTime = 0;
	private shiftTime = 0;
	private gear = 0;

	update(deltaTime: number, { telemetry, impact, absActive, tractionActive }: DrivingSignals): Feel {
		if (impact > 0 && impact >= this.impact * clamp01(this.impactTime / IMPACT_TIME)) {
			this.impact = impact;
			this.impactTime = IMPACT_TIME;
		}
		if (telemetry.gear !== this.gear) {
			if (this.gear !== 0 && telemetry.gear !== 0) this.shiftTime = SHIFT_TIME;
			this.gear = telemetry.gear;
		}
		const hit = this.impactTime > 0 ? this.impact * clamp01(this.impactTime / IMPACT_TIME) : 0;
		const shift = this.shiftTime > 0 ? SHIFT_LEVEL : 0;
		this.impactTime -= deltaTime;
		this.shiftTime -= deltaTime;

		let roughness = 0;
		let slip = 0;
		let spin = 0;
		let lock = 0;
		const { wheels } = telemetry;
		for (const wheel of wheels) {
			if (!wheel.inContact) continue;
			roughness += wheel.surfaceRoughness / wheels.length;
			const level = clamp01((wheel.normalizedSlip - SLIP.from) / (SLIP.full - SLIP.from));
			slip = Math.max(slip, level);
			if (wheel.slipRatio > 0) spin = Math.max(spin, level);
			else if (telemetry.brake > 0) lock = Math.max(lock, level);
		}
		const moving = telemetry.speed > MOVING;
		const ground = moving ? roughness * (0.3 + 0.7 * clamp01(telemetry.speed / FULL_SPEED)) : 0;
		if (!moving) slip = lock = 0;

		const { feel } = this;
		feel.strong = clamp01(Math.max(hit, 0.55 * ground));
		feel.weak = clamp01(
			Math.max(0.6 * hit, shift, 0.4 * slip, 0.35 * ground, telemetry.revLimiterActive ? 0.3 : 0),
		);
		feel.left = clamp01(Math.max(absActive && moving ? 0.55 : 0, 0.5 * lock));
		feel.right = clamp01(Math.max(tractionActive ? 0.3 : 0, 0.5 * spin));
		return feel;
	}
}
