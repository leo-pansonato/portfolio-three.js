import { WheelTelemetry } from "./VehicleTelemetry";

/** O metal começa a raspar quando a pastilha, superaquecida, só entrega esta parte da força (0–1) */
export const SCRAPE_EFFICIENCY = 0.9;
/** E raspa por inteiro nesta (0–1) */
const FULL_EFFICIENCY = 0.6;
/** Potência de frenagem de uma roda em que ela raspa por inteiro (W) */
const FULL_POWER = 80e3;

/**
 * Quanto as partículas de metal da pastilha raspam o disco (0–1): só freando, com o freio já perdendo força pelo calor.
 * Aparece em faíscas, que aumentam enquanto o freio piora.
 */
export function brakeScrape({ brakeEfficiency, brakePower }: Readonly<WheelTelemetry>): number {
	const wear = (SCRAPE_EFFICIENCY - brakeEfficiency) / (SCRAPE_EFFICIENCY - FULL_EFFICIENCY);
	return wear <= 0 ? 0 : Math.min(1, wear) * Math.min(1, brakePower / FULL_POWER);
}
