import { CAR_PRICES, ownsCar } from "../../../game/economy/dealership";
import type { Progress } from "../../../game/progress/progress";

/** Créditos como texto */
export function price(credits: number): string {
	return credits.toLocaleString("pt-BR");
}

/** Situação do carro para o jogador, na escolha de carros */
export function carNote(progress: Progress, id: string, vehicleId: string): string {
	if (id === vehicleId) return "Em uso";
	if (ownsCar(progress, id)) return "Na garagem";
	return progress.garage.length === 0 ? "Disponível para testar" : `${price(CAR_PRICES[id])} créditos`;
}
