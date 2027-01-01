import { deepFreeze } from "../../core/deepFreeze";

/** Peças que o jogador pode trocar (docs/planejamento-jogo/10, "Melhorias") */
export const PART_KINDS = [
	"exhaust",
	"turbo",
	"engine",
	"brakes",
	"suspension",
	"frontBar",
	"rearBar",
	"weight",
	"transmission",
	"differential",
	"tires",
	"frontAero",
	"rearAero",
] as const;
export type PartKind = (typeof PART_KINDS)[number];

/** Nível de uma peça: 0 é a de fábrica; 1 a 3 são Rua, Esporte e Pista */
export const PART_LEVELS = [0, 1, 2, 3] as const;
export type PartLevel = (typeof PART_LEVELS)[number];

/** Peças instaladas num carro */
export type VehicleParts = Readonly<Record<PartKind, PartLevel>>;

/** Fatores sobre os valores de fábrica (adimensionais) */
export interface PartScales {
	/** Atrito de pico do pneu */
	grip: number;
	/** Aderência do pneu em piso solto, além do que o piso já tira */
	looseGrip: number;
	tireStiffness: number;
	rollingResistance: number;
	torque: number;
	/** Faixa de rotação: curva de torque, troca e corte */
	revs: number;
	/** Limitador de velocidade */
	topSpeed: number;
	shiftTime: number;
	/** Eficiência da transmissão */
	efficiency: number;
	brakeTorque: number;
	/** Energia que o disco de freio absorve por grau */
	discCapacity: number;
	springRate: number;
	damping: number;
	frontAntiRoll: number;
	rearAntiRoll: number;
	mass: number;
	drag: number;
}

/** Somas aos valores de fábrica */
export interface PartOffsets {
	/** Massa a mais sobre o eixo dianteiro (kg) */
	frontMass: number;
	/** Quanto o carro fica mais baixo (m) */
	rideDrop: number;
	/** Quanto o centro de massa desce no chassi (m) */
	centerOfMassDrop: number;
	/** Área de pressão vertical Cl·A sobre cada eixo (m²) */
	frontDownforce: number;
	rearDownforce: number;
	/** Temperatura a mais que a pastilha aguenta sem perder força (°C) */
	fadeTemperature: number;
}

export interface PartEffect {
	readonly scale?: Readonly<Partial<PartScales>>;
	readonly add?: Readonly<Partial<PartOffsets>>;
}

/** Efeito dos níveis 1, 2 e 3 de cada peça; valem para qualquer carro */
export const PART_EFFECTS: Readonly<Record<PartKind, readonly [PartEffect, PartEffect, PartEffect]>> = deepFreeze({
	// o composto de pista gruda mais no asfalto, rola pior e não tem desenho para areia
	tires: [
		{ scale: { grip: 1.05, tireStiffness: 1.04, rollingResistance: 1.05 } },
		{ scale: { grip: 1.1, tireStiffness: 1.1, rollingResistance: 1.15, looseGrip: 0.88 } },
		{ scale: { grip: 1.17, tireStiffness: 1.18, rollingResistance: 1.3, looseGrip: 0.7 } },
	],
	// as três do motor, no mesmo nível, multiplicam o torque por 1,08, 1,18 e 1,32
	exhaust: [{ scale: { torque: 1.02 } }, { scale: { torque: 1.04 } }, { scale: { torque: 1.07 } }],
	// turbina e intercooler pesam na frente
	turbo: [
		{ scale: { torque: 1.035 }, add: { frontMass: 6 } },
		{ scale: { torque: 1.08 }, add: { frontMass: 14 } },
		{ scale: { torque: 1.14 }, add: { frontMass: 24 } },
	],
	// a partir do Esporte, o limitador de fábrica sobe
	engine: [
		{ scale: { torque: 1.08 / (1.02 * 1.035) }, add: { frontMass: 2 } },
		{ scale: { torque: 1.18 / (1.04 * 1.08), revs: 1.02, topSpeed: 1.1 }, add: { frontMass: 4 } },
		{ scale: { torque: 1.32 / (1.07 * 1.14), revs: 1.04, topSpeed: 1.25 }, add: { frontMass: 8 } },
	],
	transmission: [{ scale: { shiftTime: 0.8 } }, { scale: { shiftTime: 0.6 } }, { scale: { shiftTime: 0.4 } }],
	// menos perda; o bloqueio é ajuste do jogador, não da peça
	differential: [{ scale: { efficiency: 1.015 } }, { scale: { efficiency: 1.03 } }, { scale: { efficiency: 1.045 } }],
	// não encurtam uma parada só, porque o pneu já é o limite: aguentam várias seguidas
	brakes: [
		{ scale: { brakeTorque: 1.05, discCapacity: 1.15 }, add: { fadeTemperature: 60 } },
		{ scale: { brakeTorque: 1.1, discCapacity: 1.3 }, add: { fadeTemperature: 150 } },
		{ scale: { brakeTorque: 1.2, discCapacity: 1.5 }, add: { fadeTemperature: 250 } },
	],
	suspension: [
		{ scale: { springRate: 1.15, damping: 1.1 }, add: { rideDrop: 0.01 } },
		{ scale: { springRate: 1.35, damping: 1.2 }, add: { rideDrop: 0.02 } },
		{ scale: { springRate: 1.6, damping: 1.35 }, add: { rideDrop: 0.03 } },
	],
	weight: [
		{ scale: { mass: 0.97 } },
		{ scale: { mass: 0.93 }, add: { centerOfMassDrop: 0.01 } },
		{ scale: { mass: 0.87 }, add: { centerOfMassDrop: 0.02 } },
	],
	frontBar: [{ scale: { frontAntiRoll: 1.2 } }, { scale: { frontAntiRoll: 1.5 } }, { scale: { frontAntiRoll: 1.9 } }],
	rearBar: [{ scale: { rearAntiRoll: 1.2 } }, { scale: { rearAntiRoll: 1.5 } }, { scale: { rearAntiRoll: 1.9 } }],
	// as duas juntas multiplicam o arrasto por 1,02, 1,07 e 1,15
	frontAero: [
		{ scale: { drag: 1.008 }, add: { frontDownforce: 0.18 } },
		{ scale: { drag: 1.025 }, add: { frontDownforce: 0.495 } },
		{ scale: { drag: 1.055 }, add: { frontDownforce: 0.945 } },
	],
	rearAero: [
		{ scale: { drag: 1.02 / 1.008 }, add: { rearDownforce: 0.22 } },
		{ scale: { drag: 1.07 / 1.025 }, add: { rearDownforce: 0.605 } },
		{ scale: { drag: 1.15 / 1.055 }, add: { rearDownforce: 1.155 } },
	],
});

/** Todas as peças no mesmo nível */
export function uniformParts(level: PartLevel): VehicleParts {
	return Object.fromEntries(PART_KINDS.map((kind) => [kind, level])) as VehicleParts;
}

export const STOCK_PARTS: VehicleParts = deepFreeze(uniformParts(0));

export function sameParts(a: VehicleParts, b: VehicleParts): boolean {
	return PART_KINDS.every((kind) => a[kind] === b[kind]);
}

export function isPartLevel(value: unknown): value is PartLevel {
	return (PART_LEVELS as readonly unknown[]).includes(value);
}
