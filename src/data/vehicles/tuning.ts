import { deepFreeze } from "../../core/deepFreeze";
import type { PartKind, PartLevel, VehicleParts } from "./parts";
import type { VehicleDefinition } from "./types";

/**
 * Menor e maior valor de cada ajuste, na ordem da tela. Todos somam ao que o carro já tem montado, em números inteiros:
 * zero em tudo é o carro como está.
 */
export const TUNING_RANGES = deepFreeze({
	/** Pressão dos pneus (décimos de bar) */
	frontPressure: [-6, 6],
	rearPressure: [-6, 6],
	/** Relação final e de cada marcha (%): positivo encurta. A faixa das marchas nunca deixa uma passar da vizinha */
	finalDrive: [-15, 15],
	gear1: [-6, 6],
	gear2: [-6, 6],
	gear3: [-6, 6],
	gear4: [-6, 6],
	gear5: [-6, 6],
	gear6: [-6, 6],
	gear7: [-6, 6],
	gear8: [-6, 6],
	gear9: [-6, 6],
	/** Cambagem (décimos de grau): negativa inclina o topo da roda para dentro */
	frontCamber: [-30, 15],
	rearCamber: [-30, 15],
	/** Convergência de cada roda (décimos de grau): positiva aponta as rodas para dentro */
	frontToe: [-5, 5],
	rearToe: [-5, 5],
	/** Cáster (décimos de grau) */
	caster: [-20, 30],
	/** Rigidez das barras estabilizadoras (%) */
	frontBar: [-50, 50],
	rearBar: [-50, 50],
	/** Rigidez das molas (%) */
	frontSpring: [-30, 30],
	rearSpring: [-30, 30],
	/** Altura da carroceria em cada eixo (mm) */
	frontHeight: [-20, 20],
	rearHeight: [-20, 20],
	/** Amortecedor na volta e na ida (%) */
	frontRebound: [-40, 40],
	rearRebound: [-40, 40],
	frontBump: [-40, 40],
	rearBump: [-40, 40],
	/** Pressão do ar em cada eixo (%) */
	frontAero: [-60, 40],
	rearAero: [-60, 40],
	/** Parte do freio que vai para a frente (pontos percentuais) */
	brakeBalance: [-12, 12],
	/** Força do freio no fundo do pedal (%) */
	brakeForce: [-20, 20],
	/** Bloqueio dos diferenciais, acelerando e soltando o acelerador (pontos percentuais) */
	frontPower: [-100, 100],
	frontCoast: [-100, 100],
	rearPower: [-100, 100],
	rearCoast: [-100, 100],
	/** Parte da força que vai para trás (pontos percentuais) */
	centerSplit: [-20, 30],
} as const satisfies Record<string, readonly [number, number]>);

export type TuningKind = keyof typeof TUNING_RANGES;
export type Tuning = Readonly<Record<TuningKind, number>>;

export const TUNING_KINDS = Object.keys(TUNING_RANGES) as TuningKind[];

export const STOCK_TUNING: Tuning = deepFreeze(tuningOf(() => 0));

/** Ajustes guardados por carro */
export const SETUP_COUNT = 3;

/** Peça, e nível dela, que permite um ajuste */
export interface TuningNeed {
	readonly part: PartKind;
	readonly level: PartLevel;
}

const RACE_SUSPENSION: TuningNeed = { part: "suspension", level: 3 };
const SPORT_DIFFERENTIAL: TuningNeed = { part: "differential", level: 2 };

/** O que o carro precisa ter para mexer em cada ajuste; null = nada, como a pressão dos pneus */
export function tuningNeed(kind: TuningKind): TuningNeed | null {
	switch (kind) {
		case "frontPressure":
		case "rearPressure":
			return null;
		case "finalDrive":
			return { part: "transmission", level: 2 };
		case "frontBar":
		case "rearBar":
		case "frontAero":
		case "rearAero":
			return { part: kind, level: 3 };
		case "brakeBalance":
		case "brakeForce":
			return { part: "brakes", level: 3 };
		case "frontPower":
		case "frontCoast":
		case "rearPower":
		case "rearCoast":
		case "centerSplit":
			return SPORT_DIFFERENTIAL;
		default:
			return gearOf(kind) > 0 ? { part: "transmission", level: 3 } : RACE_SUSPENSION;
	}
}

/** Número da marcha que o ajuste muda; 0 se não é de uma marcha */
export function gearOf(kind: TuningKind): number {
	return kind.startsWith("gear") ? Number(kind.slice(4)) : 0;
}

export function isUnlocked(kind: TuningKind, parts: VehicleParts): boolean {
	const need = tuningNeed(kind);
	return need === null || parts[need.part] >= need.level;
}

/** Ajustes que valem com estas peças: os outros ficam guardados, à espera da peça */
export function activeTuning(tuning: Tuning, parts: VehicleParts): Tuning {
	return tuningOf((kind) => (isUnlocked(kind, parts) ? tuning[kind] : 0));
}

/** Limites do ajuste neste carro; null se ele não tem o que ajustar */
export function tuningRange(
	kind: TuningKind,
	{ powertrain }: Readonly<VehicleDefinition>,
): readonly [number, number] | null {
	const { front, rear, center } = powertrain.differentials;
	// o bloqueio vai de 0 a 100%
	const lock = (factory?: number) =>
		factory === undefined ? null : ([-Math.round(100 * factory), 100 - Math.round(100 * factory)] as const);
	switch (kind) {
		case "frontPower":
			return lock(front?.powerLocking);
		case "frontCoast":
			return lock(front?.coastLocking);
		case "rearPower":
			return lock(rear?.powerLocking);
		case "rearCoast":
			return lock(rear?.coastLocking);
		case "centerSplit":
			return center ? TUNING_RANGES.centerSplit : null;
		default:
			return gearOf(kind) > powertrain.gearRatios.length ? null : TUNING_RANGES[kind];
	}
}

export function sameTuning(a: Tuning, b: Tuning): boolean {
	return TUNING_KINDS.every((kind) => a[kind] === b[kind]);
}

/** Lê ajustes guardados: um valor estranho volta a zero */
export function parseTuning(value: unknown): Tuning {
	const raw = (typeof value === "object" && value !== null ? value : {}) as Partial<Record<TuningKind, unknown>>;
	return tuningOf((kind) => {
		const [min, max] = TUNING_RANGES[kind];
		const stored = raw[kind];
		return Number.isInteger(stored) && (stored as number) >= min && (stored as number) <= max
			? (stored as number)
			: 0;
	});
}

function tuningOf(value: (kind: TuningKind) => number): Tuning {
	return Object.fromEntries(TUNING_KINDS.map((kind) => [kind, value(kind)])) as Tuning;
}
