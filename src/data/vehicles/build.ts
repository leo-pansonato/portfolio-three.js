import { deepFreeze } from "../../core/deepFreeze";
import { sameParts, STOCK_PARTS, VehicleParts } from "./parts";
import { sameTuning, STOCK_TUNING, Tuning } from "./tuning";

/** O que o jogador fez num carro: as peças e os ajustes */
export interface VehicleBuild {
	readonly parts: VehicleParts;
	readonly tuning: Tuning;
}

export const STOCK_BUILD: VehicleBuild = deepFreeze({ parts: STOCK_PARTS, tuning: STOCK_TUNING });

export function sameBuild(a: VehicleBuild, b: VehicleBuild): boolean {
	return sameParts(a.parts, b.parts) && sameTuning(a.tuning, b.tuning);
}
