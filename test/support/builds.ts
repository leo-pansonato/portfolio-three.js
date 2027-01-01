import { STOCK_BUILD, VehicleBuild } from "../../src/data/vehicles/build";
import { uniformParts, VehicleParts } from "../../src/data/vehicles/parts";
import { Tuning } from "../../src/data/vehicles/tuning";

/** Carro com estas peças e sem ajustes */
export function withParts(parts: VehicleParts): VehicleBuild {
	return { ...STOCK_BUILD, parts };
}

/** Carro com estes ajustes; só valem os que as peças permitem */
export function withTuning(tuning: Partial<Tuning>, parts = uniformParts(3)): VehicleBuild {
	return { parts, tuning: { ...STOCK_BUILD.tuning, ...tuning } };
}
