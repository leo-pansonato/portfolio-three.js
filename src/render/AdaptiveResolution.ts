/** Frações da resolução nativa, da maior para a menor */
const SCALES = [1, 0.85, 0.72, 0.6];
/** Onde fica quando baixar a resolução não acelerou, mas a placa de vídeo é o limite: o aparelho pelo menos esquenta menos */
const COOL_LEVEL = 2;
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
/** Descer até o fim e ganhar menos que isto: a resolução não é o gargalo */
const MIN_GAIN = 0.07;
/** Fração do quadro ocupada pelo processador a partir da qual ele é o limite */
const CPU_SHARE = 0.6;
/** Tela ou economia de energia presas a 30 quadros: duração (s), tolerância e variação entre os quadros (s) */
const LOCKED = { frame: 1 / 30, tolerance: 0.04, spread: 0.0025 };
/** Espera antes de tentar subir (s); dobra a cada tentativa que falha */
const RAISE_WAIT = 10;
const MAX_WAIT = 160;

/**
 * Escolhe a fração da resolução que mantém ~60 quadros por segundo, com histerese: desce, passo a passo, enquanto a
 * mediana do quadro estoura, e sobe só depois de um tempo folgado. O julgamento vem no fim da descida, e não a cada passo:
 * num celular quente, a placa de vídeo fica mais lenta enquanto se mede, e o ganho de um passo só se perde nisso. A
 * resolução cheia só volta sem folga se o limite é o processador ou a tela. Só decide; quem chama aplica `scale`.
 */
export default class AdaptiveResolution {
	private level = 0;
	private readonly samples = new Float32Array(WINDOW);
	private readonly works = new Float32Array(WINDOW);
	private count = 0;
	private elapsed = 0;
	private settle = SETTLE_START;
	private wait = RAISE_WAIT;
	/** Tempo até poder subir e até poder reduzir de novo (s) */
	private raiseIn = 0;
	private lowerIn = 0;
	private raised = false;
	/** Mediana de quando a descida começou (s); 0 fora dela */
	private medianBefore = 0;

	get scale(): number {
		return SCALES[this.level];
	}

	/**
	 * Registra um quadro; devolve true quando `scale` mudou
	 * @param frameTime tempo desde o quadro anterior (s)
	 * @param workTime parte dele em que o processador trabalhou (s)
	 */
	update(frameTime: number, workTime: number): boolean {
		this.raiseIn = Math.max(0, this.raiseIn - frameTime);
		this.lowerIn = Math.max(0, this.lowerIn - frameTime);
		if (this.settle > 0) {
			this.settle -= frameTime;
			return false;
		}
		this.works[this.count] = workTime;
		this.samples[this.count++] = frameTime;
		this.elapsed += frameTime;
		if (this.count < WINDOW && (this.elapsed < WINDOW_TIME || this.count < WINDOW_MIN)) return false;
		// as posições não usadas vão para o fim da ordenação
		const { count } = this;
		const samples = this.samples.fill(Infinity, count).sort();
		const median = samples[count >> 1];
		const work = this.works.fill(Infinity, count).sort()[count >> 1];
		const spread = samples[Math.floor(0.85 * count)] - samples[Math.floor(0.15 * count)];
		this.count = 0;
		this.elapsed = 0;

		const { raised } = this;
		this.raised = false;
		if (median > SLOW) {
			if (this.lowerIn > 0) return false;
			if (raised) this.backOff();
			if (this.level < SCALES.length - 1) {
				this.medianBefore ||= median;
				return this.change(this.level + 1);
			}
			return this.judge(median, work, spread);
		}
		if (this.medianBefore > 0) {
			// coube
			this.medianBefore = 0;
			this.raiseIn = this.wait;
		}
		if (median < FAST && this.level > 0 && this.raiseIn === 0) {
			this.raiseIn = this.wait;
			this.raised = true;
			return this.change(this.level - 1);
		}
		return false;
	}

	/** No fim da descida e ainda lento: valeu a pena? */
	private judge(median: number, work: number, spread: number): boolean {
		const before = this.medianBefore;
		this.medianBefore = 0;
		if (before === 0 || median < before * (1 - MIN_GAIN)) return false;
		const { frame, tolerance, spread: steady } = LOCKED;
		const locked = Math.abs(median / frame - 1) < tolerance && spread < steady;
		this.lowerIn = this.wait = MAX_WAIT;
		return this.change(locked || work > CPU_SHARE * median ? 0 : COOL_LEVEL);
	}

	private backOff(): void {
		this.wait = Math.min(this.wait * 2, MAX_WAIT);
	}

	private change(level: number): boolean {
		this.level = level;
		this.settle = SETTLE_CHANGE;
		return true;
	}
}
