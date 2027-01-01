/** Modos de corrida, com a duração (s); null = até acabarem as vidas ou o ritmo cair */
export const RUN_MODES = {
	livre: { name: "Livre", time: null },
	sprint: { name: "3 minutos", time: 180 },
	competitiva: { name: "10 minutos", time: 600 },
} as const satisfies Record<string, { name: string; time: number | null }>;
export type RunMode = keyof typeof RUN_MODES;
export const RUN_MODE_IDS = Object.keys(RUN_MODES) as RunMode[];

/** Abaixo desta velocidade nada pontua; na segunda, o multiplicador de velocidade chega ao máximo (m/s) */
export const SCORING_SPEED = 120 / 3.6;
export const TOP_SPEED = 300 / 3.6;
export const MAX_SPEED_MULTIPLIER = 10;

export const MAX_COMBO = 10;
/** Tempo do combo, renovado a cada passagem (s), e quanto ele cai por segundo depois disso */
export const COMBO_TIME = 6;
export const COMBO_DECAY = 2;

/** Passar por um carro: maior espaço entre as laterais (m), o que soma ao combo e pontos antes dos multiplicadores */
export const PASSES = {
	limpo: { gap: 2.6, combo: 0.1, points: 100 },
	perto: { gap: 1.25, combo: 0.25, points: 250 },
	raspando: { gap: 0.55, combo: 0.5, points: 500 },
	/** Entre dois carros: não depende só do espaço, ver `THREADING` */
	entre: { gap: 0, combo: 1, points: 1000 },
} as const satisfies Record<string, { gap: number; combo: number; points: number }>;
export type PassKind = keyof typeof PASSES;
/** Um carro de cada lado, no máximo a esta distância (m) e com este tempo entre um e outro (s) */
export const THREADING = { gap: 2.3, time: 0.7 };
/** Quanto é preciso andar a mais que o outro carro para a passagem valer (m/s) */
export const PASS_SPEED = 20 / 3.6;

/** Vidas da corrida e batidas leves que cabem em cada uma */
export const LIVES = 3;
export const LIGHT_HITS = 4;
/** Perda de velocidade a partir da qual a batida é forte (m/s), e por quanto tempo os choques contam como a mesma (s) */
export const HEAVY_HIT = 4;
export const HIT_TIME = 0.4;

/** Tempo fora das faixas até a pontuação parar (s); dentro delas, volta na mesma medida */
export const SHOULDER_TIME = 3;
/** Tempo abaixo da velocidade mínima até a corrida acabar (s) */
export const SLOW_TIME = 8;
/** Do fim de uma corrida até outra poder começar (s) */
export const REST_TIME = 5;

/** Bônus por dirigir do jeito mais difícil */
export const BONUSES = { interior: 1.2, manual: 1.1 } as const;

/** Pontos que valem um crédito */
export const POINTS_PER_CREDIT = 1000;

/** Prêmio único pela primeira corrida em cada classe (créditos) */
export const CLASS_PRIZE = 1500;

export function creditsFor(points: number): number {
	return Math.floor(points / POINTS_PER_CREDIT);
}

/** @param speed ao longo da via (m/s) */
export function speedMultiplier(speed: number): number {
	if (speed < SCORING_SPEED) return 0;
	const range = (speed - SCORING_SPEED) / (TOP_SPEED - SCORING_SPEED);
	return 1 + (MAX_SPEED_MULTIPLIER - 1) * Math.min(1, range);
}

/** @param gap espaço entre as laterais (m) */
export function classifyPass(gap: number): PassKind | null {
	if (gap <= PASSES.raspando.gap) return "raspando";
	if (gap <= PASSES.perto.gap) return "perto";
	return gap <= PASSES.limpo.gap ? "limpo" : null;
}
