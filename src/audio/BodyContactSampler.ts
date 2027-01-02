import { ImpactBank, impactSound, parseImpactBank, ScrapeContact, scrapeSound, ScrapeSound } from "./bodyContact";
import { loadSampleBank } from "./loadSampleBank";

const BANK_URL = "audio/impacts/body.json";
/** Nível das batidas e da raspagem na saída */
const LEVEL = { impact: 0.85, scrape: 0.75 };
/** Constante de tempo da raspagem (s) */
const SCRAPE_TIME = 0.035;
/** Variação do tom entre batidas (fração) */
const PITCH_SPREAD = 0.07;

interface Loop {
	source: AudioBufferSourceNode;
	gain: GainNode;
}

/**
 * Batidas e raspagens da lataria, com gravações reais tocadas pelo próprio Web Audio (sem síntese na thread de áudio).
 * Até o banco carregar, ou se ele faltar, fica mudo.
 */
export default class BodyContactSampler {
	private readonly output: GainNode;
	private readonly scrapeFilter: BiquadFilterNode;
	private readonly scrapePanner: StereoPannerNode;
	private readonly scrape: ScrapeSound = { rub: 0, gouge: 0, rate: 1, cutoff: 3500 };
	private bank: ImpactBank | null = null;
	private buffer: AudioBuffer | null = null;
	private loops: Record<"rub" | "gouge", Loop> | null = null;
	/** Última variação tocada: a próxima é sempre outra */
	private lastStart = -1;
	/** Sem raspagem desde o último quadro: nada a mudar */
	private silent = true;
	private disposed = false;

	constructor(
		private readonly context: AudioContext,
		destination: AudioNode,
	) {
		this.output = context.createGain();
		this.output.connect(destination);
		this.scrapeFilter = context.createBiquadFilter();
		this.scrapeFilter.type = "lowpass";
		this.scrapeFilter.Q.value = 0;
		this.scrapePanner = context.createStereoPanner();
		this.scrapeFilter.connect(this.scrapePanner).connect(this.output);
		this.load().catch((error: unknown) => console.warn("Sons de batida indisponíveis", error));
	}

	/**
	 * @param intensity força da batida (0–1)
	 * @param pan lado do contato: −1 (esquerda) a 1 (direita)
	 * @returns nível tocado; 0 se o banco ainda não chegou
	 */
	hit(intensity: number, pan: number): number {
		if (!this.bank || !this.buffer) return 0;
		const { context } = this;
		const { kind, gain } = impactSound(intensity);
		const variations = this.bank.impacts[kind];
		const others = variations.filter((span) => span.start !== this.lastStart);
		const pool = others.length > 0 ? others : variations;
		const span = pool[Math.floor(Math.random() * pool.length)];
		this.lastStart = span.start;

		const source = context.createBufferSource();
		source.buffer = this.buffer;
		source.playbackRate.value = 1 + PITCH_SPREAD * (2 * Math.random() - 1);
		const level = context.createGain();
		level.gain.value = LEVEL.impact * gain;
		const panner = context.createStereoPanner();
		panner.pan.value = pan;
		source.connect(level).connect(panner).connect(this.output);
		source.onended = () => panner.disconnect();
		source.start(0, span.start, span.end - span.start);
		return gain;
	}

	/**
	 * Contato deslizando neste quadro; chamado por quadro
	 * @param pan lado do contato: −1 (esquerda) a 1 (direita)
	 */
	setScrape(contact: Readonly<ScrapeContact>, pan: number): void {
		if (!this.loops) return;
		const { rate, cutoff } = scrapeSound(contact, this.scrape);
		const silent = this.scrape.rub === 0 && this.scrape.gouge === 0;
		if (silent && this.silent) return;
		this.silent = silent;
		const now = this.context.currentTime;
		for (const name of ["rub", "gouge"] as const) {
			const { source, gain } = this.loops[name];
			gain.gain.setTargetAtTime(LEVEL.scrape * this.scrape[name], now, SCRAPE_TIME);
			// calado, o tom fica onde está: mudá-lo no fim soaria como um motor parando
			if (this.scrape[name] > 0) source.playbackRate.setTargetAtTime(rate, now, SCRAPE_TIME);
		}
		if (this.scrape.rub > 0) {
			this.scrapeFilter.frequency.setTargetAtTime(cutoff, now, SCRAPE_TIME);
			this.scrapePanner.pan.setTargetAtTime(pan, now, SCRAPE_TIME);
		}
	}

	dispose(): void {
		this.disposed = true;
		if (this.loops) for (const { source } of Object.values(this.loops)) source.stop();
		this.loops = null;
		this.output.disconnect();
	}

	private async load(): Promise<void> {
		const { bank, buffer } = await loadSampleBank(this.context, BANK_URL, parseImpactBank);
		if (this.disposed) return;
		this.bank = bank;
		this.buffer = buffer;
		this.loops = {
			rub: this.startLoop(bank.scrapes.rub, buffer),
			gouge: this.startLoop(bank.scrapes.gouge, buffer),
		};
	}

	private startLoop(span: Readonly<{ start: number; end: number }>, buffer: AudioBuffer): Loop {
		const source = this.context.createBufferSource();
		source.buffer = buffer;
		source.loop = true;
		source.loopStart = span.start;
		source.loopEnd = span.end;
		const gain = this.context.createGain();
		gain.gain.value = 0;
		source.connect(gain).connect(this.scrapeFilter);
		source.start(0, span.start);
		return { source, gain };
	}
}
