/** Velocidade (m/s) ou acelerador (0–1) a partir dos quais o painel aparece inteiro */
const FAST = 90 / 3.6;
const STRONG_THROTTLE = 0.7;
/** Tempo de acelerador forte até valer (s): no teclado a tecla já é 100%, e um toque não conta */
const THROTTLE_HOLD = 0.5;
/** Tempo tranquilo até o conta-giros se recolher (s) */
const CALM_DELAY = 4;

/** Decide quando o painel se recolhe: devagar e com pouco acelerador, só a velocidade fica */
export default class HudPresence {
	private quietTime = 0;
	private pushTime = 0;

	/**
	 * @param speed m/s
	 * @param throttle 0–1
	 * @returns true enquanto o passeio está tranquilo
	 */
	update(speed: number, throttle: number, deltaTime: number): boolean {
		this.pushTime = throttle > STRONG_THROTTLE ? this.pushTime + deltaTime : 0;
		if (speed > FAST || this.pushTime >= THROTTLE_HOLD) this.wake();
		else this.quietTime += deltaTime;
		return this.quietTime >= CALM_DELAY;
	}

	/** Traz o painel inteiro de volta */
	wake(): void {
		this.quietTime = 0;
	}
}
