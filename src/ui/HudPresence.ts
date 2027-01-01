/** Tempo tranquilo até o conta-giros se recolher (s) */
const CALM_DELAY = 4;
/** Aceleração que conta como tocada forte, acima do que um passeio pede (g) */
const STRONG_PUSH = 0.3;
const STRONG_TURN = 0.45;
/** Parte do corte de giro a partir da qual a rotação importa */
const HIGH_REVS = 0.8;

export interface DrivingSignals {
	/** Aceleração para a frente e para o lado (g) */
	readonly longitudinalG: number;
	readonly lateralG: number;
	/** Rotação sobre o corte de giro (0–1) */
	readonly revs: number;
	/** O motorista troca as marchas */
	readonly manual: boolean;
	readonly gear: number;
	/** ABS, tração ou estabilidade agindo */
	readonly assisting: boolean;
}

/** Decide quando o painel se recolhe: no passeio só a velocidade fica; qualquer tocada forte traz tudo de volta */
export default class HudPresence {
	private quietTime = 0;
	private gear = 0;

	/** @returns true enquanto o passeio está tranquilo */
	update({ longitudinalG, lateralG, revs, manual, gear, assisting }: DrivingSignals, deltaTime: number): boolean {
		const shifted = manual && gear !== this.gear;
		this.gear = gear;
		const busy =
			assisting ||
			shifted ||
			revs > HIGH_REVS ||
			Math.abs(longitudinalG) > STRONG_PUSH ||
			Math.abs(lateralG) > STRONG_TURN;
		if (busy) this.wake();
		else this.quietTime += deltaTime;
		return this.quietTime >= CALM_DELAY;
	}

	/** Traz o painel inteiro de volta */
	wake(): void {
		this.quietTime = 0;
	}
}
