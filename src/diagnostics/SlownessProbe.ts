import { summarize } from "./FrameProfiler";

/** Parte do jogo que o teste desliga por alguns segundos */
export type ProbeCut = "bordas" | "acabamento" | "formato" | "chão" | "céu" | "carro" | "materiais" | "resolução";

interface ProbeStep {
	readonly label: string;
	readonly cut: ProbeCut | null;
	/** Espera antes de contar os quadros (s) */
	readonly wait: number;
}

/** Tempo para uma mudança valer antes de medir (s) */
const SETTLE = 0.7;
const MEASURE = 3;
/** Quanto se dirige antes de procurar: a lentidão só aparece depois de alguns segundos (s) */
const DRIVE = 12;

/**
 * Som, painel, sombras e física já foram inocentados num iPhone 16 Pro Max: o tempo vai embora pintando os pontos da tela.
 * Estes passos dizem em quê.
 */
const STEPS: readonly ProbeStep[] = [
	{ label: "Depois de dirigir", cut: null, wait: DRIVE },
	{ label: "Sem suavizar bordas", cut: "bordas", wait: SETTLE },
	{ label: "Sem acabamento", cut: "acabamento", wait: SETTLE },
	{ label: "Imagem de 8 bits", cut: "formato", wait: SETTLE },
	{ label: "Tudo normal", cut: null, wait: SETTLE },
	{ label: "Sem o chão", cut: "chão", wait: SETTLE },
	{ label: "Sem céu e serras", cut: "céu", wait: SETTLE },
	{ label: "Sem o seu carro", cut: "carro", wait: SETTLE },
	{ label: "Cores lisas", cut: "materiais", wait: SETTLE },
	{ label: "Resolução mínima", cut: "resolução", wait: SETTLE },
	{ label: "Tudo normal", cut: null, wait: SETTLE },
];

/** O que um passo mediu (ms) */
export interface ProbeResult {
	readonly label: string;
	readonly frame: number;
	readonly worst: number;
	/** JavaScript do jogo */
	readonly work: number;
}

/**
 * Procura no próprio aparelho o que deixa o jogo lento: desliga uma parte por vez, com o jogador dirigindo, e guarda o
 * tempo dos quadros de cada passo. Só mede e diz o que desligar; quem chama desliga.
 */
export default class SlownessProbe {
	private step = -1;
	private elapsed = 0;
	private frames: number[] = [];
	private works: number[] = [];
	private done: ProbeResult[] = [];

	/** @param onCut chamado quando a parte desligada muda */
	constructor(private readonly onCut: (cut: ProbeCut | null) => void) {}

	get running(): boolean {
		return this.step >= 0;
	}

	get cut(): ProbeCut | null {
		return STEPS[this.step]?.cut ?? null;
	}

	get results(): readonly ProbeResult[] {
		return this.done;
	}

	/** Passo atual, para a tela; null fora do teste */
	get progress(): string | null {
		return this.running ? `${STEPS[this.step].label} (${this.step + 1} de ${STEPS.length})` : null;
	}

	start(): void {
		this.stop();
		this.done = [];
		this.step = 0;
	}

	/** Interrompe e religa tudo; os passos prontos ficam */
	stop(): void {
		const { cut } = this;
		this.step = -1;
		this.elapsed = 0;
		this.frames = [];
		this.works = [];
		if (cut) this.onCut(null);
	}

	/**
	 * Um quadro
	 * @param frameTime desde o anterior (s)
	 * @param workTime parte dele no processador (s)
	 */
	update(frameTime: number, workTime: number): void {
		if (!this.running) return;
		const { label, wait, cut } = STEPS[this.step];
		this.elapsed += frameTime;
		if (this.elapsed < wait) return;
		this.frames.push(1000 * frameTime);
		this.works.push(1000 * workTime);
		if (this.elapsed < wait + MEASURE) return;
		const { median, p95 } = summarize(Float32Array.from(this.frames));
		this.done.push({ label, frame: median, worst: p95, work: summarize(Float32Array.from(this.works)).median });
		if (this.step === STEPS.length - 1) return this.stop();
		this.step++;
		this.elapsed = 0;
		this.frames = [];
		this.works = [];
		if (this.cut !== cut) this.onCut(this.cut);
	}
}
