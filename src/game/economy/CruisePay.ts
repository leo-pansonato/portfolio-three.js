import type { RoadPlace } from "../../world/road/roadPlace";

/** Créditos por minuto de passeio */
export const CRUISE_PAY = 300;
/** Velocidade mínima ao longo da via (m/s) */
const CRUISE_SPEED = 30 / 3.6;
/** Distância máxima do eixo (m): bem longe, o lugar ao longo da via anda aos saltos */
const MAX_OFFSET = 30;
const PAY_TIME = 60;

/** Paga quem dirige por um trecho novo da via, em qualquer ritmo. Parado, voltando ou repetindo o caminho, não rende. */
export default class CruisePay {
	/** Ponto mais distante já alcançado nesta via (m) */
	private farthest = 0;
	/** Passeio ainda não pago (s) */
	private time = 0;

	/** Outra via: tudo nela é novo; o minuto em andamento continua */
	restart(): void {
		this.farthest = 0;
	}

	/**
	 * @param place lugar em relação à via
	 * @param speed velocidade no sentido dela (m/s)
	 * @returns créditos ganhos neste passo
	 */
	step(dt: number, { along, offset }: Readonly<RoadPlace>, speed: number): number {
		if (along <= this.farthest || Math.abs(offset) > MAX_OFFSET) return 0;
		this.farthest = along;
		if (speed < CRUISE_SPEED) return 0;
		this.time += dt;
		if (this.time < PAY_TIME) return 0;
		this.time -= PAY_TIME;
		return CRUISE_PAY;
	}
}
