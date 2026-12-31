import type { SpeedUnit } from "../../settings/settings";
import { metersPerSecondToKmh } from "../format";

const KMH_PER_MPH = 1.609344;

/** Número com vírgula decimal; o que arredonda para zero perde o sinal */
export function decimal(value: number, digits = 0): string {
	const text = Math.abs(value).toFixed(digits);
	return (value < 0 && Number(text) !== 0 ? "−" : "") + text.replace(".", ",");
}

export function percent(fraction: number): string {
	return `${decimal(fraction * 100)}%`;
}

/** @param speed velocidade (m/s) */
export function speedText(speed: number, unit: SpeedUnit): string {
	const kmh = metersPerSecondToKmh(speed);
	return unit === "mph" ? `${decimal(kmh / KMH_PER_MPH)} mph` : `${decimal(kmh)} km/h`;
}

type Color = readonly [number, number, number];
/** Cor a partir de cada valor, em ordem crescente */
export type ColorScale = readonly (readonly [number, Color])[];

/** Disco: cinza até o ferro começar a brilhar, depois do vermelho escuro ao laranja, como em `render/BrakeGlow` (°C) */
export const DISC_COLORS: ColorScale = [
	[490, [150, 150, 158]],
	[600, [140, 24, 14]],
	[800, [232, 48, 18]],
	[1000, [255, 138, 40]],
];

/** Pneu: amarelo na faixa de trabalho e magenta quando já solta fumaça (°C) */
export const TIRE_COLORS: ColorScale = [
	[20, [255, 255, 255]],
	[70, [246, 200, 14]],
	[130, [246, 200, 14]],
	[200, [255, 31, 125]],
];

export function scaleColor(scale: ColorScale, value: number): string {
	let next = scale.findIndex(([limit]) => value <= limit);
	if (next < 0) next = scale.length - 1;
	const [high, to] = scale[next];
	const [low, from] = scale[Math.max(0, next - 1)];
	const t = high > low ? Math.min(1, (value - low) / (high - low)) : 0;
	return `rgb(${from.map((channel, i) => Math.round(channel + (to[i] - channel) * t)).join(" ")})`;
}
