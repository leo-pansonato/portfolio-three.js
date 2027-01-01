/** Volta do M4 de fábrica (s): vale índice 500. Muda quando a física muda, e um teste avisa */
export const REFERENCE_LAP = 55.73;

/** Classes, da mais lenta para a mais rápida, e o maior índice de cada uma */
export const PERFORMANCE_CLASSES = [
	{ name: "Rua", limit: 520 },
	{ name: "Esporte", limit: 600 },
	{ name: "Pista", limit: Infinity },
] as const;
export type PerformanceClass = (typeof PERFORMANCE_CLASSES)[number]["name"];

/**
 * Desempenho do carro inteiro num número só, pelo quadrado da velocidade média na volta: um décimo de segundo vale
 * cerca de 2 pontos.
 * @param lap tempo na pista de prova (s)
 */
export function performanceIndex(lap: number): number {
	const ratio = REFERENCE_LAP / lap;
	return Math.round(500 * ratio * ratio);
}

export function classOf(index: number): PerformanceClass {
	return PERFORMANCE_CLASSES.find(({ limit }) => index <= limit)!.name;
}
