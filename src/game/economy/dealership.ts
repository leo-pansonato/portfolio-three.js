import { deepFreeze } from "../../core/deepFreeze";
import { PART_KINDS } from "../../data/vehicles/parts";
import { carOf, NEW_CAR, Progress } from "../progress/progress";
import { PART_PRICES } from "./workshop";

/** Preço de cada carro do catálogo (créditos) */
export const CAR_PRICES: Readonly<Record<string, number>> = deepFreeze({
	bmw_f82: 24_000,
	mercedes_g63: 24_000,
});

/** Parte do preço do carro e das peças que volta na venda */
const RESALE = 0.6;

export function ownsCar(progress: Progress, vehicleId: string): boolean {
	return progress.garage.includes(vehicleId);
}

/** Antes de escolher o primeiro carro, todos podem ser dirigidos à vontade */
export function canDrive(progress: Progress, vehicleId: string): boolean {
	return progress.garage.length === 0 || ownsCar(progress, vehicleId);
}

/** O carro pedido, se o jogador pode dirigi-lo; senão, o primeiro dele */
export function drivableCar(progress: Progress, vehicleId: string): string {
	if (canDrive(progress, vehicleId)) return vehicleId;
	// um arquivo importado pode citar um carro que este jogo não tem
	return progress.garage.find((id) => id in CAR_PRICES) ?? vehicleId;
}

/** Quanto falta pagar pelo carro: o primeiro é de graça (créditos) */
export function carCost(progress: Progress, vehicleId: string): number {
	return progress.garage.length === 0 ? 0 : CAR_PRICES[vehicleId];
}

/**
 * Compra um carro de fábrica; se já é do jogador ou faltam créditos, o progresso volta como estava
 * @param price preço mostrado a quem comprou; se não é mais esse, nada é cobrado (créditos)
 */
export function buyCar(progress: Progress, vehicleId: string, price: number): Progress {
	if (ownsCar(progress, vehicleId) || price > progress.credits) return progress;
	if (price !== carCost(progress, vehicleId)) return progress;
	return { ...progress, credits: progress.credits - price, garage: [...progress.garage, vehicleId] };
}

/** Quanto a venda do carro paga, com as peças dele (créditos); null se ele não pode ser vendido */
export function resaleOf(progress: Progress, vehicleId: string): number | null {
	// o primeiro carro foi de graça e fica para sempre
	if (progress.garage.indexOf(vehicleId) < 1) return null;
	const { owned } = carOf(progress, vehicleId);
	let paid = CAR_PRICES[vehicleId];
	for (const kind of PART_KINDS)
		for (const level of owned[kind] ?? []) if (level !== 0) paid += PART_PRICES[kind][level - 1];
	return Math.round(RESALE * paid);
}

/** Vende o carro com todas as peças; a distância percorrida nele continua guardada */
export function sellCar(progress: Progress, vehicleId: string): Progress {
	const resale = resaleOf(progress, vehicleId);
	if (resale === null) return progress;
	const { distance } = carOf(progress, vehicleId);
	return {
		...progress,
		credits: progress.credits + resale,
		garage: progress.garage.filter((id) => id !== vehicleId),
		cars: { ...progress.cars, [vehicleId]: { ...NEW_CAR, distance } },
	};
}
