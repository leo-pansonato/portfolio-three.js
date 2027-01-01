import { useEffect, useState } from "react";

import { sameBuild, VehicleBuild } from "../../../data/vehicles/build";
import type { VehicleFigures } from "../../../game/garage/figures";
import type { MenuActions } from "../mountMenu";

/** Espera o jogador parar de mexer no carro antes de medir (ms) */
const MEASURE_DELAY = 150;

/** Um carro do catálogo com estas peças e ajustes */
export interface CarBuild extends VehicleBuild {
	readonly vehicleId: string;
}

/** Números medidos do carro; null enquanto a medição não termina */
export function useFigures(actions: MenuActions, { vehicleId, parts, tuning }: CarBuild): VehicleFigures | null {
	const [measured, setMeasured] = useState<(CarBuild & { figures: VehicleFigures }) | null>(null);
	useEffect(() => {
		let current = true;
		const timer = setTimeout(() => {
			void actions
				.measure(vehicleId, { parts, tuning })
				.then((figures) => current && setMeasured({ vehicleId, parts, tuning, figures }));
		}, MEASURE_DELAY);
		return () => {
			current = false;
			clearTimeout(timer);
		};
	}, [actions, vehicleId, parts, tuning]);
	return measured?.vehicleId === vehicleId && sameBuild(measured, { parts, tuning }) ? measured.figures : null;
}
