import { deepFreeze } from "../../core/deepFreeze";
import type { VehicleBuild } from "../../data/vehicles/build";
import { isPartLevel, PART_KINDS, PartKind, PartLevel, STOCK_PARTS, VehicleParts } from "../../data/vehicles/parts";
import { parseTuning, SETUP_COUNT, STOCK_TUNING, Tuning } from "../../data/vehicles/tuning";
import { classOf, isIndex, PerformanceClass } from "../garage/performance";
import { CLASS_PRIZE, creditsFor, RUN_MODE_IDS, RunMode } from "../scoring/rules";

/** Quantas corridas de cada classe, em cada modo, ficam na lista das melhores */
const BEST_RUNS = 3;

/** O que o jogador conquistou. Cada mudança gera um objeto novo; não altere no lugar. */
export interface Progress {
	/** Inteiro, ≥ 0 */
	readonly credits: number;
	/** Ids dos carros do jogador, na ordem em que vieram: o primeiro é o de graça. Vazia enquanto ele não escolhe */
	readonly garage: readonly string[];
	/** Por id do carro; um carro ainda sem nada guardado não aparece */
	readonly cars: Readonly<Record<string, CarProgress>>;
	/** Melhores corridas de cada modo, de todas as classes, da maior para a menor */
	readonly runs: Readonly<Record<RunMode, readonly RunRecord[]>>;
}

export interface RunRecord {
	/** Inteiro, > 0 */
	readonly points: number;
	readonly vehicleId: string;
	/** Índice de desempenho do carro na corrida; null nas de antes das classes */
	readonly index: number | null;
}

export interface CarProgress {
	/** Distância percorrida (m) */
	readonly distance: number;
	/** Níveis comprados de cada peça, em ordem; a de fábrica não conta */
	readonly owned: Readonly<Partial<Record<PartKind, readonly PartLevel[]>>>;
	/** Peças no carro: de fábrica ou compradas */
	readonly installed: VehicleParts;
	/** Ajustes guardados, sempre `SETUP_COUNT` */
	readonly setups: readonly Tuning[];
	/** Qual deles está em uso */
	readonly setup: number;
}

/** Carro como sai da fábrica */
export const NEW_CAR: CarProgress = deepFreeze({
	distance: 0,
	owned: {},
	installed: STOCK_PARTS,
	setups: Array.from({ length: SETUP_COUNT }, () => STOCK_TUNING),
	setup: 0,
});

export const EMPTY_PROGRESS: Progress = deepFreeze({
	credits: 0,
	garage: [],
	cars: {},
	runs: { livre: [], sprint: [], competitiva: [] },
});

export function carOf(progress: Progress, vehicleId: string): CarProgress {
	return progress.cars[vehicleId] ?? NEW_CAR;
}

/** O carro como ele está: as peças instaladas e o ajuste em uso */
export function buildOf({ installed, setups, setup }: CarProgress): VehicleBuild {
	return { parts: installed, tuning: setups[setup] };
}

export function earn(progress: Progress, credits: number): Progress {
	return { ...progress, credits: progress.credits + credits };
}

/** As melhores de uma classe, da maior para a menor; null = as de antes das classes */
export function runsOfClass(runs: readonly RunRecord[], name: PerformanceClass | null): readonly RunRecord[] {
	return runs.filter(({ index }) => (index === null ? null : classOf(index)) === name);
}

/**
 * Prêmio pela estreia numa classe (créditos); 0 se já houve corrida nela. As melhores de cada classe nunca somem, então
 * ele sai uma vez só.
 */
export function classPrize({ runs }: Progress, index: number | null): number {
	if (index === null) return 0;
	const name = classOf(index);
	return RUN_MODE_IDS.some((mode) => runsOfClass(runs[mode], name).length > 0) ? 0 : CLASS_PRIZE;
}

/** Maior pontuação de um carro num modo, em qualquer classe; 0 sem corrida guardada */
export function carRecord(runs: readonly RunRecord[], vehicleId: string): number {
	return Math.max(0, ...runs.filter((run) => run.vehicleId === vehicleId).map(({ points }) => points));
}

/** Guarda a corrida, se for das melhores do modo na classe dela ou a melhor do carro, e paga os créditos dela */
export function finishRun(progress: Progress, mode: RunMode, run: RunRecord): Progress {
	const name = run.index === null ? null : classOf(run.index);
	const ranked = [...progress.runs[mode], run].sort((a, b) => b.points - a.points);
	const dropped = runsOfClass(ranked, name).slice(BEST_RUNS);
	const isCarBest = (other: RunRecord) => other === ranked.find(({ vehicleId }) => vehicleId === other.vehicleId);
	const best = ranked.filter((other) => !dropped.includes(other) || isCarBest(other));
	const credits = creditsFor(run.points) + classPrize(progress, run.index);
	return { ...earn(progress, credits), runs: { ...progress.runs, [mode]: best } };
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
		runs[mode] = best.map(({ points, vehicleId, index }) => ({ points, vehicleId, index }));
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
	// os ajustes são grátis: um valor estranho volta ao original em vez de condenar o progresso
	const stored: unknown[] = Array.isArray(value.setups) ? value.setups : [];
	const setups = NEW_CAR.setups.map((_, i) => parseTuning(stored[i]));
	const setup = setups.findIndex((_, i) => i === value.setup);
	return { distance, owned, installed: installed as VehicleParts, setups, setup: Math.max(0, setup) };
}

function isRun(value: unknown): value is RunRecord {
	if (!isObject(value) || typeof value.vehicleId !== "string") return false;
	if (value.index !== null && !isIndex(value.index)) return false;
	return Number.isSafeInteger(value.points) && (value.points as number) > 0;
}

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
