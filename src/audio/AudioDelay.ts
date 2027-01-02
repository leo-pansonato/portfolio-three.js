/** Atraso a partir do qual som e imagem parecem soltos (s) */
const NOTICEABLE = 0.1;
/** Fila de som pronto do Safari (s): depois de um engasgo, ela pode ficar cheia para sempre */
const QUEUE = 0.256;
/** Tempo mínimo entre dois acertos (s): cada um cala o som por um instante */
const MIN_INTERVAL = 6;
/** Os dois relógios andam em ritmos um pouco diferentes: quanto a referência acompanha (s por s) */
const DRIFT = 0.0005;

/**
 * Descobre quanto o som está atrasado em relação ao jogo. O relógio do som só anda quando ele é calculado: se o aparelho
 * engasga, esse relógio fica para trás. No Safari, o que faltou é calculado depois, de uma vez, e a fila de saída passa a
 * ficar mais cheia, sem voltar ao normal sozinha. Só mede; quem chama esvazia a fila e avisa com `reset`.
 */
export default class AudioDelay {
	/** Menor diferença entre os relógios: o som em dia */
	private base = Infinity;
	private lag = 0;
	/** O pior engasgo desde o último acerto (s) */
	private peak = 0;
	private lastTime = 0;
	private readyAt = -Infinity;

	/** Atraso estimado (s) */
	get seconds(): number {
		return Math.max(this.lag, Math.min(this.peak, QUEUE));
	}

	/**
	 * Chamar por quadro, com o som tocando
	 * @param time relógio do jogo (s)
	 * @param audioTime relógio do som (s)
	 * @returns true quando vale a pena esvaziar a fila
	 */
	update(time: number, audioTime: number): boolean {
		const difference = time - audioTime;
		this.base = Math.min(this.base + DRIFT * (time - this.lastTime), difference);
		this.lastTime = time;
		this.lag = difference - this.base;
		this.peak = Math.max(this.peak, this.lag);
		return this.seconds > NOTICEABLE && time >= this.readyAt;
	}

	/** O som recomeçou com a fila vazia */
	reset(time: number): void {
		this.base = Infinity;
		this.lag = this.peak = 0;
		this.lastTime = time;
		this.readyAt = time + MIN_INTERVAL;
	}
}
