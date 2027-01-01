import { STOCK_BUILD, VehicleBuild } from "../../src/data/vehicles/build";
import { VehicleParts } from "../../src/data/vehicles/parts";
import { Tuning } from "../../src/data/vehicles/tuning";

/** Carro com estas peças e sem ajustes */
export function withParts(parts: VehicleParts): VehicleBuild {
	return { ...STOCK_BUILD, parts };
}

/** Carro de fábrica só com estes ajustes */
export function withTuning(tuning: Partial<Tuning>): VehicleBuild {
	return { ...STOCK_BUILD, tuning: { ...STOCK_BUILD.tuning, ...tuning } };
}
