import { gearOf, TuningKind } from "../../../data/vehicles/tuning";
import type { VehicleDefinition } from "../../../data/vehicles/types";
import { decimal, formatLength, formatPressure, formatQuantity, UnitSettings } from "../../../settings/units";
import { AIR_DENSITY } from "../../../vehicle/aerodynamics";
import { STANDARD_GRAVITY } from "../../../vehicle/VehicleTelemetry";

export interface TuneGroup {
	readonly title: string;
	/** O que a mudança faz ao dirigir */
	readonly hint: string;
	/** O que há em cada ponta da barra */
	readonly ends: readonly [string, string];
	readonly rows: readonly (readonly [TuningKind, string])[];
}

export interface TuneSection {
	readonly name: string;
	readonly groups: readonly TuneGroup[];
}

const FRONT = "Dianteira";
const REAR = "Traseira";
const GEARS = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((gear) => [`gear${gear}` as TuningKind, `${gear}ª marcha`] as const);

/** As nove áreas do ajuste fino, na ordem das abas */
export const TUNE_SECTIONS: readonly TuneSection[] = [
	{
		name: "Pneus",
		groups: [
			{
				title: "Pressão",
				hint: "Um pouco abaixo da original segura mais. Alta responde rápido e escorrega antes; baixa ajuda na terra.",
				ends: ["Baixa", "Alta"],
				rows: [
					["frontPressure", FRONT],
					["rearPressure", REAR],
				],
			},
		],
	},
	{
		name: "Marchas",
		groups: [
			{
				title: "Relação final",
				hint: "Muda todas as marchas juntas. Curta acelera mais; longa chega a mais velocidade.",
				ends: ["Longa", "Curta"],
				rows: [["finalDrive", "Diferencial"]],
			},
			{
				title: "Cada marcha",
				hint: "Aproxime as marchas que você mais usa para não deixar o giro cair.",
				ends: ["Longa", "Curta"],
				rows: GEARS,
			},
		],
	},
	{
		name: "Alinhamento",
		groups: [
			{
				title: "Cambagem",
				hint: "Negativa apoia melhor o pneu nas curvas. Demais, ele perde apoio em retas e freadas.",
				ends: ["Negativa", "Positiva"],
				rows: [
					["frontCamber", FRONT],
					["rearCamber", REAR],
				],
			},
			{
				title: "Convergência",
				hint: "Rodas da frente abertas entram mais rápido na curva; as de trás fechadas dão estabilidade.",
				ends: ["Abertas", "Fechadas"],
				rows: [
					["frontToe", FRONT],
					["rearToe", REAR],
				],
			},
			{
				title: "Cáster",
				hint: "Mais cáster inclina as rodas da frente para dentro da curva ao virar o volante.",
				ends: ["Menos", "Mais"],
				rows: [["caster", FRONT]],
			},
		],
	},
	{
		name: "Barras",
		groups: [
			{
				title: "Barras estabilizadoras",
				hint: "Mais firme na frente, o carro fica estável; mais firme atrás, ele gira mais na curva.",
				ends: ["Macia", "Firme"],
				rows: [
					["frontBar", FRONT],
					["rearBar", REAR],
				],
			},
		],
	},
	{
		name: "Molas",
		groups: [
			{
				title: "Molas",
				hint: "Firmes respondem rápido; macias seguram melhor em piso ruim.",
				ends: ["Macia", "Firme"],
				rows: [
					["frontSpring", FRONT],
					["rearSpring", REAR],
				],
			},
			{
				title: "Altura do carro",
				hint: "Baixo inclina menos; alto raspa menos fora do asfalto.",
				ends: ["Baixo", "Alto"],
				rows: [
					["frontHeight", FRONT],
					["rearHeight", REAR],
				],
			},
		],
	},
	{
		name: "Amortecedores",
		groups: [
			{
				title: "Na volta da mola",
				hint: "Firme segura a carroceria depois da ondulação; demais, a roda demora a voltar ao chão.",
				ends: ["Macio", "Firme"],
				rows: [
					["frontRebound", "Dianteiro"],
					["rearRebound", "Traseiro"],
				],
			},
			{
				title: "Na compressão",
				hint: "Firme inclina menos ao frear e virar; macio engole melhor os buracos.",
				ends: ["Macio", "Firme"],
				rows: [
					["frontBump", "Dianteiro"],
					["rearBump", "Traseiro"],
				],
			},
		],
	},
	{
		name: "Aerodinâmica",
		groups: [
			{
				title: "Pressão do ar",
				hint: "Mais pressão segura o carro em alta velocidade e tira velocidade máxima. Valores a 200 km/h.",
				ends: ["Velocidade", "Curva"],
				rows: [
					["frontAero", FRONT],
					["rearAero", REAR],
				],
			},
		],
	},
	{
		name: "Freio",
		groups: [
			{
				title: "Freio",
				hint: "Mais na frente freia reto; mais atrás ajuda a entrar na curva. Menos pressão evita travar as rodas sem ABS.",
				ends: ["Menos", "Mais"],
				rows: [
					["brakeBalance", "Parte na frente"],
					["brakeForce", "Pressão"],
				],
			},
		],
	},
	{
		name: "Diferencial",
		groups: [
			{
				title: "Eixo dianteiro",
				hint: "Mais bloqueio puxa o carro para fora da curva e faz a frente abrir.",
				ends: ["Solto", "Travado"],
				rows: [
					["frontPower", "Acelerando"],
					["frontCoast", "Sem acelerar"],
				],
			},
			{
				title: "Eixo traseiro",
				hint: "Mais bloqueio arranca melhor e facilita o drift; menos gira mais fácil.",
				ends: ["Solto", "Travado"],
				rows: [
					["rearPower", "Acelerando"],
					["rearCoast", "Sem acelerar"],
				],
			},
			{
				title: "Entre os eixos",
				hint: "Mais força atrás solta a traseira; mais na frente dá tração e estabilidade.",
				ends: ["Frente", "Trás"],
				rows: [["centerSplit", "Parte atrás"]],
			},
		],
	},
];

const percent = (fraction: number) => `${Math.round(100 * fraction)}%`;
const degrees = (radians: number) => `${decimal((radians * 180) / Math.PI, 1)}°`;
const perMillimeter = (rate: number) => `${decimal(rate / 1000, 1)}\u00a0N/mm`;
const damping = (rate: number) => `${decimal(rate / 1000, 1)}\u00a0kN·s/m`;
/** Velocidade em que a pressão do ar é mostrada (m/s) */
const AIR_SPEED = 200 / 3.6;

/** O que o ajuste dá neste carro, já montado com ele, na unidade do jogador */
export function tunedValue(kind: TuningKind, car: VehicleDefinition, units: UnitSettings): string {
	const { suspension, tire, powertrain, alignment, configs, aerodynamics } = car;
	const { antiRollStiffness, axles } = suspension;
	const { camber, toe, caster } = alignment.current;
	const { front, rear, center } = powertrain.differentials;
	const { brakeTorque } = configs;
	const height = (drop: number) => formatLength("travel", clearance(car) - drop, units);
	const air = (share: number) => {
		const force = 0.5 * AIR_DENSITY * aerodynamics.downforceArea * share * AIR_SPEED * AIR_SPEED;
		return formatQuantity("weight", force / STANDARD_GRAVITY, units);
	};
	switch (kind) {
		case "frontPressure":
			return formatPressure(tire.pressure.front, units);
		case "rearPressure":
			return formatPressure(tire.pressure.rear, units);
		case "finalDrive":
			return decimal(powertrain.finalDriveRatio, 2);
		case "frontCamber":
			return degrees(camber.front);
		case "rearCamber":
			return degrees(camber.rear);
		case "frontToe":
			return degrees(toe.front);
		case "rearToe":
			return degrees(toe.rear);
		case "caster":
			return degrees(caster);
		case "frontBar":
			return perMillimeter(antiRollStiffness.front);
		case "rearBar":
			return perMillimeter(antiRollStiffness.rear);
		case "frontSpring":
			return perMillimeter(suspension.springRate * axles.front.spring);
		case "rearSpring":
			return perMillimeter(suspension.springRate * axles.rear.spring);
		case "frontHeight":
			return height(axles.front.drop + sag(car, axles.front.spring));
		case "rearHeight":
			return height(axles.rear.drop + sag(car, axles.rear.spring));
		case "frontRebound":
			return damping(suspension.reboundDamping * axles.front.rebound);
		case "rearRebound":
			return damping(suspension.reboundDamping * axles.rear.rebound);
		case "frontBump":
			return damping(suspension.compressionDamping * axles.front.compression);
		case "rearBump":
			return damping(suspension.compressionDamping * axles.rear.compression);
		case "frontAero":
			return air(aerodynamics.downforceFront);
		case "rearAero":
			return air(1 - aerodynamics.downforceFront);
		case "brakeBalance":
			return percent(brakeTorque.front / (brakeTorque.front + brakeTorque.rear));
		case "brakeForce":
			return formatQuantity("torque", 2 * (brakeTorque.front + brakeTorque.rear), units);
		case "frontPower":
			return percent(front?.powerLocking ?? 0);
		case "frontCoast":
			return percent(front?.coastLocking ?? 0);
		case "rearPower":
			return percent(rear?.powerLocking ?? 0);
		case "rearCoast":
			return percent(rear?.coastLocking ?? 0);
		case "centerSplit":
			return percent(1 - (center?.torqueSplit ?? 1));
		default:
			return decimal(powertrain.gearRatios[gearOf(kind) - 1], 2);
	}
}

/** Do chão ao ponto mais baixo da carroceria com a suspensão esticada (m) */
function clearance({ physics }: VehicleDefinition): number {
	let lowest = 0;
	for (const points of physics.hulls) for (let i = 1; i < points.length; i += 3) lowest = Math.min(lowest, points[i]);
	return physics.wheelRadius + physics.suspensionRestLength + lowest;
}

/** Quanto a mola afunda com o carro parado (m) */
function sag({ physics, suspension }: VehicleDefinition, spring: number): number {
	return (physics.mass * STANDARD_GRAVITY) / (4 * suspension.springRate * spring);
}
