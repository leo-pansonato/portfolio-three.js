/** Trecho do áudio do banco (s) */
export interface SampleSpan {
	start: number;
	end: number;
}

/** Encostada, batida e colisão */
export type ImpactKind = "bump" | "crash" | "wreck";

/** Gravações de lataria: variações de cada batida e dois laços de raspagem, leve (`rub`) e funda (`gouge`) */
export interface ImpactBank {
	audio: string;
	impacts: Record<ImpactKind, SampleSpan[]>;
	scrapes: Record<"rub" | "gouge", SampleSpan>;
}

/** Contato que continua, com a lataria deslizando */
export interface ScrapeContact {
	/** Impulso de contato por quadro (N·s) */
	impulse: number;
	/** Velocidade com que a lataria desliza sobre o outro corpo (m/s) */
	slide: number;
}

/** O que cada laço de raspagem toca */
export interface ScrapeSound {
	rub: number;
	gouge: number;
	/** Velocidade de reprodução */
	rate: number;
	/** Corte dos agudos (Hz) */
	cutoff: number;
}

/**
 * Faixas de intensidade (0–1) e nível nas duas pontas. Num muro, a M4 passa a "batida" perto de 10 km/h e a "colisão"
 * perto de 25.
 */
const IMPACTS: readonly { kind: ImpactKind; from: number; quiet: number; loud: number }[] = [
	{ kind: "bump", from: 0.25, quiet: 0.25, loud: 0.8 },
	{ kind: "crash", from: 0.83, quiet: 0.7, loud: 1 },
	{ kind: "wreck", from: 0.92, quiet: 0.95, loud: 1.15 },
];

/** Impulso por quadro em que a raspagem começa a soar e em que é plena (N·s); entre eles, escala logarítmica */
const SCRAPE_IMPULSE = { min: 6, full: 300 };
/** Deslize em que a raspagem começa a soar e em que é plena (m/s) */
const SCRAPE_SLIDE = { min: 0.4, full: 14 };

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

function isSpan(span: unknown): span is SampleSpan {
	const { start, end } = (span ?? {}) as Partial<SampleSpan>;
	return typeof start === "number" && typeof end === "number" && start >= 0 && end > start;
}

/** Valida o manifesto do banco */
export function parseImpactBank(data: unknown): ImpactBank {
	const bank = data as Partial<ImpactBank> | null;
	const valid =
		typeof bank?.audio === "string" &&
		IMPACTS.every(({ kind }) => {
			const spans = bank.impacts?.[kind];
			return Array.isArray(spans) && spans.length > 0 && spans.every(isSpan);
		}) &&
		isSpan(bank.scrapes?.rub) &&
		isSpan(bank.scrapes?.gouge);
	if (!valid) throw new Error("Banco de batidas inválido");
	return bank as ImpactBank;
}

/** Som e nível de uma batida de intensidade 0–1 */
export function impactSound(intensity: number): { kind: ImpactKind; gain: number } {
	let index = IMPACTS.length - 1;
	while (index > 0 && intensity < IMPACTS[index].from) index--;
	const { kind, from, quiet, loud } = IMPACTS[index];
	const to = IMPACTS[index + 1]?.from ?? 1;
	return { kind, gain: quiet + (loud - quiet) * clamp01((intensity - from) / (to - from)) };
}

/** Raspagem: mais força troca o roçar pelo sulco; mais velocidade clareia e acelera o som */
export function scrapeSound({ impulse, slide }: Readonly<ScrapeContact>, out: ScrapeSound): ScrapeSound {
	const { min, full } = SCRAPE_IMPULSE;
	const force = clamp01(Math.log(Math.max(impulse, min) / min) / Math.log(full / min));
	const speed = clamp01((slide - SCRAPE_SLIDE.min) / (SCRAPE_SLIDE.full - SCRAPE_SLIDE.min));
	const level = Math.sqrt(speed) * force;
	out.rub = level * (1 - 0.7 * force);
	out.gouge = level * force;
	out.rate = 0.8 + 0.35 * speed;
	out.cutoff = 3500 + 12500 * speed;
	return out;
}
