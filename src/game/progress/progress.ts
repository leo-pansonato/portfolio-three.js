import { deepFreeze } from "../../core/deepFreeze";
import { creditsFor, RUN_MODE_IDS, RunMode } from "../scoring/rules";

/** Quantas corridas de cada modo ficam na lista das melhores */
const BEST_RUNS = 3;

/** O que o jogador conquistou. Cada mudança gera um objeto novo; não altere no lugar. */
export interface Progress {
	/** Inteiro, ≥ 0 */
	readonly credits: number;
	/** Por id do carro; um carro ainda sem nada guardado não aparece */
	readonly cars: Readonly<Record<string, CarProgress>>;
	/** Melhores corridas de cada modo, da maior para a menor */
	readonly runs: Readonly<Record<RunMode, readonly RunRecord[]>>;
}

export interface RunRecord {
	/** Inteiro, > 0 */
	readonly points: number;
	readonly vehicleId: string;
}

export interface CarProgress {
	/** Distância percorrida (m) */
	readonly distance: number;
}

export const EMPTY_PROGRESS: Progress = deepFreeze({
	credits: 0,
	cars: {},
	runs: { livre: [], sprint: [], competitiva: [] },
});

export function earn(progress: Progress, credits: number): Progress {
	return { ...progress, credits: progress.credits + credits };
}

/** Guarda a corrida, se estiver entre as melhores do modo, e paga os créditos dela */
export function finishRun(progress: Progress, mode: RunMode, run: RunRecord): Progress {
	const best = [...progress.runs[mode], run].sort((a, b) => b.points - a.points).slice(0, BEST_RUNS);
	return { ...earn(progress, creditsFor(run.points)), runs: { ...progress.runs, [mode]: best } };
}

/** @param meters distância a somar ao carro (m) */
export function addDistance(progress: Progress, vehicleId: string, meters: number): Progress {
	const distance = (progress.cars[vehicleId]?.distance ?? 0) + meters;
	return { ...progress, cars: { ...progress.cars, [vehicleId]: { ...progress.cars[vehicleId], distance } } };
}

/** Lê um dado guardado; null se algum valor não puder ser verdadeiro, em vez de zerar o que o jogador tinha */
export function parseProgress(value: unknown): Progress | null {
	if (!isObject(value) || !isObject(value.cars) || !isObject(value.runs)) return null;
	const { credits } = value;
	if (!Number.isSafeInteger(credits) || (credits as number) < 0) return null;
	const cars: Record<string, CarProgress> = {};
	for (const [id, car] of Object.entries(value.cars)) {
		if (!isObject(car) || typeof car.distance !== "number" || !(car.distance >= 0)) return null;
		if (!Number.isFinite(car.distance)) return null;
		cars[id] = { distance: car.distance };
	}
	const runs: Record<RunMode, readonly RunRecord[]> = { ...EMPTY_PROGRESS.runs };
	for (const mode of RUN_MODE_IDS) {
		const best = value.runs[mode] ?? [];
		if (!Array.isArray(best) || !best.every(isRun)) return null;
		runs[mode] = best.map(({ points, vehicleId }) => ({ points, vehicleId }));
	}
	return { credits: credits as number, cars, runs };
}

function isRun(value: unknown): value is RunRecord {
	if (!isObject(value) || typeof value.vehicleId !== "string") return false;
	return Number.isSafeInteger(value.points) && (value.points as number) > 0;
}

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
