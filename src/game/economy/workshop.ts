import { deepFreeze } from "../../core/deepFreeze";
import type { VehicleBuild } from "../../data/vehicles/build";
import { PART_KINDS, PartKind, PartLevel, VehicleParts } from "../../data/vehicles/parts";
import { carOf, CarProgress, Progress } from "../progress/progress";

/** Preço dos níveis 1, 2 e 3 de cada peça (créditos); iguais para todos os carros */
export const PART_PRICES: Readonly<Record<PartKind, readonly [number, number, number]>> = deepFreeze({
	exhaust: [700, 1_800, 4_500],
	turbo: [1_500, 4_000, 11_000],
	engine: [1_300, 3_200, 8_500],
	brakes: [1_500, 3_600, 8_500],
	suspension: [1_400, 3_200, 7_600],
	frontBar: [400, 900, 2_200],
	rearBar: [400, 900, 2_200],
	weight: [2_000, 5_000, 14_000],
	transmission: [1_500, 3_300, 8_000],
	differential: [1_000, 2_200, 5_000],
	tires: [1_200, 3_200, 8_000],
	frontAero: [700, 1_800, 5_000],
	rearAero: [1_100, 2_700, 7_000],
});

/** A peça de fábrica é sempre do jogador */
export function ownsPart(car: CarProgress, kind: PartKind, level: PartLevel): boolean {
	return level === 0 || (car.owned[kind]?.includes(level) ?? false);
}

/** Quanto falta pagar para montar o carro com estas peças (créditos) */
export function costOf(car: CarProgress, parts: VehicleParts): number {
	let cost = 0;
	for (const kind of PART_KINDS) {
		const level = parts[kind];
		if (level !== 0 && !ownsPart(car, kind, level)) cost += PART_PRICES[kind][level - 1];
	}
	return cost;
}

/** Compra o que faltar, instala tudo e guarda o ajuste no lugar do que está em uso; se o carro não é do jogador ou faltam créditos, o progresso volta como estava */
export function buildCar(progress: Progress, vehicleId: string, { parts, tuning }: VehicleBuild): Progress {
	const car = carOf(progress, vehicleId);
	const cost = costOf(car, parts);
	if (!progress.garage.includes(vehicleId) || cost > progress.credits) return progress;
	const owned = { ...car.owned };
	for (const kind of PART_KINDS) {
		const level = parts[kind];
		if (!ownsPart(car, kind, level)) owned[kind] = [...(owned[kind] ?? []), level].sort();
	}
	const setups = car.setups.map((saved, i) => (i === car.setup ? tuning : saved));
	return {
		...progress,
		credits: progress.credits - cost,
		cars: { ...progress.cars, [vehicleId]: { ...car, owned, installed: { ...parts }, setups } },
	};
}

/** Passa a usar outro dos ajustes guardados do carro */
export function selectSetup(progress: Progress, vehicleId: string, setup: number): Progress {
	const car = carOf(progress, vehicleId);
	if (!(setup in car.setups)) return progress;
	return { ...progress, cars: { ...progress.cars, [vehicleId]: { ...car, setup } } };
}
