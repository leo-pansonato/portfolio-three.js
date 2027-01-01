import { deepFreeze } from "../../core/deepFreeze";

/** Ajustes grátis do carro, sobre o que ele já tem montado: zero em tudo é o carro como está. Só números inteiros. */
export interface Tuning {
	/** Relação final (%): positivo encurta as marchas */
	readonly finalDrive: number;
	/** Altura da carroceria (mm) */
	readonly rideHeight: number;
	/** Rigidez das barras estabilizadoras (%) */
	readonly frontBar: number;
	readonly rearBar: number;
	/** Parte do freio que vai para a frente (pontos percentuais) */
	readonly brakeBalance: number;
	/** Força do freio no fundo do pedal (%) */
	readonly brakeForce: number;
}
export type TuningKind = keyof Tuning;

/** Menor e maior valor de cada ajuste */
export const TUNING_RANGES: Readonly<Record<TuningKind, readonly [number, number]>> = deepFreeze({
	finalDrive: [-15, 15],
	rideHeight: [-20, 20],
	frontBar: [-50, 50],
	rearBar: [-50, 50],
	brakeBalance: [-12, 12],
	brakeForce: [-20, 20],
});

export const TUNING_KINDS = Object.keys(TUNING_RANGES) as TuningKind[];

export const STOCK_TUNING: Tuning = deepFreeze({
	finalDrive: 0,
	rideHeight: 0,
	frontBar: 0,
	rearBar: 0,
	brakeBalance: 0,
	brakeForce: 0,
});

/** Ajustes guardados por carro */
export const SETUP_COUNT = 3;

export function sameTuning(a: Tuning, b: Tuning): boolean {
	return TUNING_KINDS.every((kind) => a[kind] === b[kind]);
}

/** Lê ajustes guardados: um valor estranho volta a zero */
export function parseTuning(value: unknown): Tuning {
	const raw = (typeof value === "object" && value !== null ? value : {}) as Partial<Record<TuningKind, unknown>>;
	const read = (kind: TuningKind) => {
		const [min, max] = TUNING_RANGES[kind];
		const stored = raw[kind];
		return Number.isInteger(stored) && (stored as number) >= min && (stored as number) <= max ? stored : 0;
	};
	return Object.fromEntries(TUNING_KINDS.map((kind) => [kind, read(kind)])) as unknown as Tuning;
}
