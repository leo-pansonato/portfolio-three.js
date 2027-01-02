import type { RunRecord } from "../../game/progress/progress";
import { creditsFor, PassKind, RunMode } from "../../game/scoring/rules";
import type ScoreRun from "../../game/scoring/ScoreRun";
import type { RunEnd, RunResult } from "../../game/scoring/ScoreRun";

/** Maior pontuação de um carro em cada modo; 0 sem corrida guardada */
export type CarRecords = Readonly<Record<RunMode, number>>;
export const NO_RECORDS: CarRecords = { livre: 0, sprint: 0, competitiva: 0 };

/** Parte discreta do placar; pontos, combo e tempo são lidos da corrida a cada quadro */
export interface ScoreView {
	readonly mode: RunMode;
	readonly lives: number;
	readonly lightHits: number;
	/** Fora das faixas a pontuação está por parar; suspensa, já parou */
	readonly shoulder: "dentro" | "fora" | "suspensa";
	readonly passes: number;
	readonly lastPass: PassKind | null;
	readonly lastPassPoints: number;
	/** Quantas das melhores corridas do modo estão à frente desta */
	readonly rank: number;
}

export interface RunSummary extends RunResult {
	readonly credits: number;
	/** Parte dos créditos que é o prêmio de estreia na classe */
	readonly prize: number;
	/** A melhor da classe neste modo */
	readonly record: boolean;
	/** Índice do carro na corrida */
	readonly index: number | null;
}

export const PASS_NAMES: Readonly<Record<PassKind, string>> = {
	limpo: "Ultrapassagem",
	perto: "Passou perto",
	raspando: "Raspando",
	entre: "Entre dois carros",
};

export const END_NAMES: Readonly<Record<RunEnd, string>> = {
	vidas: "Sem vidas",
	tempo: "Tempo esgotado",
	ritmo: "Corrida encerrada",
	saida: "Corrida encerrada",
};

/** Placar da corrida em curso; devolve `now` se nada mudou e null se não há corrida */
export function viewScore(now: ScoreView | null, run: ScoreRun, best: readonly RunRecord[]): ScoreView | null {
	if (!run.active) return null;
	const { mode, lives, lightHits, passes, lastPass, lastPassPoints } = run;
	const shoulder = run.suspended ? "suspensa" : run.shoulderTime > 0.5 ? "fora" : "dentro";
	let rank = 0;
	while (rank < best.length && best[rank].points >= run.points) rank++;
	const same =
		now?.mode === mode &&
		now.lives === lives &&
		now.lightHits === lightHits &&
		now.shoulder === shoulder &&
		now.passes === passes &&
		now.rank === rank;
	if (same) return now;
	return { mode, lives, lightHits, shoulder, passes, lastPass, lastPassPoints, rank };
}

/**
 * @param best melhores corridas do modo, na classe do carro, antes desta
 * @param prize prêmio de estreia na classe (créditos)
 */
export function summarize(
	result: RunResult,
	best: readonly RunRecord[],
	index: number | null,
	prize: number,
): RunSummary {
	const record = result.points > (best[0]?.points ?? 0);
	return { ...result, credits: creditsFor(result.points) + prize, prize, record, index };
}

/** Quanto da barra a corrida já encheu (0–1): cheia ao alcançar o recorde do carro, vazia se ele ainda não tem um */
export function recordProgress(points: number, record: number): number {
	return record > 0 ? Math.min(1, points / record) : 0;
}

const decimal = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const integer = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });

export function formatPoints(points: number): string {
	return integer.format(Math.floor(points));
}

/** Com uma casa até 10, para o ganho aparecer; depois, inteiro */
export function formatMultiplier(value: number): string {
	return `${value < 9.95 ? decimal.format(value) : integer.format(value)}X`;
}

/** @param seconds arredondados para cima: zero só quando acaba */
export function formatClock(seconds: number): string {
	const total = Math.ceil(seconds);
	return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}
