/** Frações da resolução nativa, da maior para a menor */
const SCALES = [1, 0.85, 0.72, 0.6];
/** Quadros por decisão; a mediana ignora engasgos isolados */
const WINDOW = 48;
/** Com quadros muito longos, decide antes de encher a janela (s), com um mínimo de quadros */
const WINDOW_TIME = 1.5;
const WINDOW_MIN = 9;
/** Tempo descartado no começo (carregamento) e depois de cada mudança, quando os alvos são realocados (s) */
const SETTLE_START = 4;
const SETTLE_CHANGE = 0.2;
/** Mediana acima disto reduz; abaixo disto permite voltar a subir (s) */
const SLOW = 1 / 52;
const FAST = 1 / 57;
/** Redução que ganha menos que isto não resolve: o gargalo não é a GPU */
const MIN_GAIN = 0.07;
/** Espera antes de tentar subir (s); dobra a cada tentativa que falha */
const RAISE_WAIT = 10;
const MAX_WAIT = 160;

/**
 * Escolhe a fração da resolução que mantém ~60 quadros por segundo, com histerese:
 * desce quando a mediana do quadro estoura, sobe só depois de um tempo folgado, e desfaz a redução
 * que não acelerou (quadro limitado pela CPU ou pelo monitor). Só decide; quem chama aplica `scale`.
 */
export default class AdaptiveResolution {
	private level = 0;
	private readonly samples = new Float32Array(WINDOW);
	private count = 0;
	private elapsed = 0;
	private settle = SETTLE_START;
	private wait = RAISE_WAIT;
	/** Tempo até poder subir e até poder reduzir de novo (s) */
	private raiseIn = 0;
	private lowerIn = 0;
	private lastChange: "lower" | "raise" | null = null;
	private medianBefore = 0;

	get scale(): number {
		return SCALES[this.level];
	}

	/** Registra a duração do quadro (s); devolve true quando `scale` mudou */
	update(frameTime: number): boolean {
		this.raiseIn = Math.max(0, this.raiseIn - frameTime);
		this.lowerIn = Math.max(0, this.lowerIn - frameTime);
		if (this.settle > 0) {
			this.settle -= frameTime;
			return false;
		}
		this.samples[this.count++] = frameTime;
		this.elapsed += frameTime;
		if (this.count < WINDOW && (this.elapsed < WINDOW_TIME || this.count < WINDOW_MIN)) return false;
		// as posições não usadas vão para o fim da ordenação
		this.samples.fill(Infinity, this.count);
		const median = this.samples.sort()[this.count >> 1];
		this.count = 0;
		this.elapsed = 0;

		const lastChange = this.lastChange;
		this.lastChange = null;
		if (lastChange === "lower") {
			if (median > this.medianBefore * (1 - MIN_GAIN)) {
				this.lowerIn = this.wait;
				this.backOff();
				return this.change(-1);
			}
			this.raiseIn = this.wait;
		}
		if (median > SLOW) {
			if (this.level === SCALES.length - 1 || this.lowerIn > 0) return false;
			if (lastChange === "raise") this.backOff();
			this.medianBefore = median;
			this.lastChange = "lower";
			return this.change(1);
		}
		if (median < FAST && this.level > 0 && this.raiseIn === 0) {
			this.raiseIn = this.wait;
			this.lastChange = "raise";
			return this.change(-1);
		}
		return false;
	}

	private backOff(): void {
		this.wait = Math.min(this.wait * 2, MAX_WAIT);
	}

	private change(step: number): boolean {
		this.level += step;
		this.settle = SETTLE_CHANGE;
		return true;
	}
}
