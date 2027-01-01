/** Volta do M4 de fábrica (s) e o índice que ela vale. A volta muda quando a física muda, e um teste avisa */
export const REFERENCE_LAP = 55.75;
export const REFERENCE_INDEX = 560;
const MIN_INDEX = 100;
const MAX_INDEX = 998;

/** Classes, da mais lenta para a mais rápida, e o maior índice de cada uma */
export const PERFORMANCE_CLASSES = [
	{ name: "D", limit: 400 },
	{ name: "C", limit: 500 },
	{ name: "B", limit: 600 },
	{ name: "A", limit: 700 },
	{ name: "S1", limit: 800 },
	{ name: "S2", limit: 900 },
	{ name: "R", limit: MAX_INDEX },
] as const;
export type PerformanceClass = (typeof PERFORMANCE_CLASSES)[number]["name"];

/**
 * Desempenho do carro inteiro num número só, pela quarta potência da velocidade média na volta: assim cada conjunto de
 * peças sobe uma classe, e um décimo de segundo vale cerca de 4 pontos.
 * @param lap tempo na pista de prova (s)
 */
export function performanceIndex(lap: number): number {
	const ratio = REFERENCE_LAP / lap;
	const squared = ratio * ratio;
	return Math.min(MAX_INDEX, Math.max(MIN_INDEX, Math.round(REFERENCE_INDEX * squared * squared)));
}

export function isIndex(value: unknown): value is number {
	return Number.isInteger(value) && (value as number) >= MIN_INDEX && (value as number) <= MAX_INDEX;
}

export function classOf(index: number): PerformanceClass {
	return PERFORMANCE_CLASSES.find(({ limit }) => index <= limit)!.name;
}

/** Próxima classe e quantos pontos faltam para ela; null na mais alta */
export function nextClass(index: number): { name: PerformanceClass; missing: number } | null {
	const current = PERFORMANCE_CLASSES.findIndex(({ limit }) => index <= limit);
	const next = PERFORMANCE_CLASSES[current + 1];
	return next ? { name: next.name, missing: PERFORMANCE_CLASSES[current].limit + 1 - index } : null;
}
