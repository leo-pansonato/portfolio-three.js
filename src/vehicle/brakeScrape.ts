import { WheelTelemetry } from "./VehicleTelemetry";

/** Quanto antes de a pastilha começar a perder força o metal já raspa (°C) */
const WARNING_RANGE = 80;
/** Quanto depois desse ponto ele raspa por inteiro (°C) */
const FULL_RANGE = 150;
/** Potência de frenagem de uma roda em que ela raspa por inteiro (W) */
const FULL_POWER = 80e3;

/**
 * Quanto as partículas de metal da pastilha raspam o disco (0–1): só freando, com o disco no limite de temperatura.
 * Avisa pelas faíscas e pelo som antes de o freio perder força, e aumenta enquanto ele esquenta.
 * @param fadeTemperature a pastilha começa a perder força (°C)
 */
export function brakeScrape(wheel: Readonly<WheelTelemetry>, fadeTemperature: number): number {
	const heat = (wheel.brakeTemperature - fadeTemperature + WARNING_RANGE) / (WARNING_RANGE + FULL_RANGE);
	return heat <= 0 ? 0 : Math.min(1, heat) * Math.min(1, wheel.brakePower / FULL_POWER);
}
