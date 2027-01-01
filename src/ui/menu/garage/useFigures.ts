import { useEffect, useState } from "react";

import { sameParts, VehicleParts } from "../../../data/vehicles/parts";
import type { VehicleFigures } from "../../../game/garage/figures";
import type { MenuActions } from "../mountMenu";

/** Espera o jogador parar de trocar de peça antes de medir (ms) */
const MEASURE_DELAY = 150;

/** Um carro com estas peças */
export interface Build {
	readonly vehicleId: string;
	readonly parts: VehicleParts;
}

/** Números medidos do carro; null enquanto a medição não termina */
export function useFigures(actions: MenuActions, { vehicleId, parts }: Build): VehicleFigures | null {
	const [measured, setMeasured] = useState<(Build & { figures: VehicleFigures }) | null>(null);
	useEffect(() => {
		let current = true;
		const timer = setTimeout(() => {
			void actions
				.measure(vehicleId, parts)
				.then((figures) => current && setMeasured({ vehicleId, parts, figures }));
		}, MEASURE_DELAY);
		return () => {
			current = false;
			clearTimeout(timer);
		};
	}, [actions, vehicleId, parts]);
	return measured?.vehicleId === vehicleId && sameParts(measured.parts, parts) ? measured.figures : null;
}
