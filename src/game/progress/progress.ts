import { deepFreeze } from "../../core/deepFreeze";
import { isPartLevel, PART_KINDS, PartKind, PartLevel, STOCK_PARTS, VehicleParts } from "../../data/vehicles/parts";
import { creditsFor, RUN_MODE_IDS, RunMode } from "../scoring/rules";

/** Quantas corridas de cada modo ficam na lista das melhores */
const BEST_RUNS = 3;

/** O que o jogador conquistou. Cada mudança gera um objeto novo; não altere no lugar. */
export interface Progress {
	/** Inteiro, ≥ 0 */
	readonly credits: number;
	/** Ids dos carros do jogador, na ordem em que vieram: o primeiro é o de graça. Vazia enquanto ele não escolhe */
	readonly garage: readonly string[];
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
	/** Níveis comprados de cada peça, em ordem; a de fábrica não conta */
	readonly owned: Readonly<Partial<Record<PartKind, readonly PartLevel[]>>>;
	/** Peças no carro: de fábrica ou compradas */
	readonly installed: VehicleParts;
}

/** Carro como sai da fábrica */
export const NEW_CAR: CarProgress = deepFreeze({ distance: 0, owned: {}, installed: STOCK_PARTS });

export const EMPTY_PROGRESS: Progress = deepFreeze({
	credits: 0,
	garage: [],
	cars: {},
	runs: { livre: [], sprint: [], competitiva: [] },
});

export function carOf(progress: Progress, vehicleId: string): CarProgress {
	return progress.cars[vehicleId] ?? NEW_CAR;
}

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
	const car = carOf(progress, vehicleId);
	return { ...progress, cars: { ...progress.cars, [vehicleId]: { ...car, distance: car.distance + meters } } };
}

/** Lê um dado guardado; null se algum valor não puder ser verdadeiro, em vez de zerar o que o jogador tinha */
export function parseProgress(value: unknown): Progress | null {
	if (!isObject(value) || !isObject(value.cars) || !isObject(value.runs)) return null;
	const { credits, garage } = value;
	if (!Number.isSafeInteger(credits) || (credits as number) < 0) return null;
	if (!Array.isArray(garage) || !garage.every((id) => typeof id === "string")) return null;
	if (new Set(garage).size !== garage.length) return null;
	const cars: Record<string, CarProgress> = {};
	for (const [id, stored] of Object.entries(value.cars)) {
		const car = parseCar(stored);
		if (!car) return null;
		cars[id] = car;
	}
	const runs: Record<RunMode, readonly RunRecord[]> = { ...EMPTY_PROGRESS.runs };
	for (const mode of RUN_MODE_IDS) {
		const best = value.runs[mode] ?? [];
		if (!Array.isArray(best) || !best.every(isRun)) return null;
		runs[mode] = best.map(({ points, vehicleId }) => ({ points, vehicleId }));
	}
	return { credits: credits as number, garage, cars, runs };
}

function parseCar(value: unknown): CarProgress | null {
	if (!isObject(value) || !isObject(value.owned) || !isObject(value.installed)) return null;
	const { distance } = value;
	if (typeof distance !== "number" || !Number.isFinite(distance) || distance < 0) return null;
	const owned: Partial<Record<PartKind, readonly PartLevel[]>> = {};
	const installed: Partial<Record<PartKind, PartLevel>> = {};
	for (const kind of PART_KINDS) {
		const levels = value.owned[kind] ?? [];
		const level = value.installed[kind];
		if (!Array.isArray(levels) || !levels.every(isPartLevel) || !isPartLevel(level)) return null;
		if (level !== 0 && !levels.includes(level)) return null;
		if (levels.length > 0) owned[kind] = levels;
		installed[kind] = level;
	}
	return { distance, owned, installed: installed as VehicleParts };
}

function isRun(value: unknown): value is RunRecord {
	if (!isObject(value) || typeof value.vehicleId !== "string") return false;
	return Number.isSafeInteger(value.points) && (value.points as number) > 0;
}

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
