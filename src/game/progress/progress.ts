import { deepFreeze } from "../../core/deepFreeze";

/** O que o jogador conquistou. Cada mudança gera um objeto novo; não altere no lugar. */
export interface Progress {
	/** Inteiro, ≥ 0 */
	readonly credits: number;
	/** Por id do carro; um carro ainda sem nada guardado não aparece */
	readonly cars: Readonly<Record<string, CarProgress>>;
}

export interface CarProgress {
	/** Distância percorrida (m) */
	readonly distance: number;
}

export const EMPTY_PROGRESS: Progress = deepFreeze({ credits: 0, cars: {} });

export function earn(progress: Progress, credits: number): Progress {
	return { ...progress, credits: progress.credits + credits };
}

/** @param meters distância a somar ao carro (m) */
export function addDistance(progress: Progress, vehicleId: string, meters: number): Progress {
	const distance = (progress.cars[vehicleId]?.distance ?? 0) + meters;
	return { ...progress, cars: { ...progress.cars, [vehicleId]: { ...progress.cars[vehicleId], distance } } };
}

/** Lê um dado guardado; null se algum valor não puder ser verdadeiro, em vez de zerar o que o jogador tinha */
export function parseProgress(value: unknown): Progress | null {
	if (!isObject(value) || !isObject(value.cars)) return null;
	const { credits } = value;
	if (!Number.isSafeInteger(credits) || (credits as number) < 0) return null;
	const cars: Record<string, CarProgress> = {};
	for (const [id, car] of Object.entries(value.cars)) {
		if (!isObject(car) || typeof car.distance !== "number" || !(car.distance >= 0)) return null;
		if (!Number.isFinite(car.distance)) return null;
		cars[id] = { distance: car.distance };
	}
	return { credits: credits as number, cars };
}

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
