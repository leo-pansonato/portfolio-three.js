import type { VehicleFigures } from "./figures";

export type Rating = "speed" | "handling" | "acceleration" | "launch" | "braking" | "offroad";

/** Número medido que dá cada nota, e os valores dele que valem 0 e 10 */
const SCALES: Readonly<Record<Rating, readonly [keyof VehicleFigures, number, number]>> = {
	speed: ["topSpeed", 150 / 3.6, 400 / 3.6],
	handling: ["cornering", 0.4, 1.9],
	acceleration: ["overtake", 14, 2],
	launch: ["launch", 9, 2],
	braking: ["braking", 50, 20],
	offroad: ["looseTraction", 0.1, 1],
};

/** Notas de 0 a 10, na mesma escala para todos os carros */
export function rate(figures: VehicleFigures): Readonly<Record<Rating, number>> {
	const rating = ([name, worst, best]: (typeof SCALES)[Rating]) =>
		10 * Math.min(1, Math.max(0, (figures[name] - worst) / (best - worst)));
	return {
		speed: rating(SCALES.speed),
		handling: rating(SCALES.handling),
		acceleration: rating(SCALES.acceleration),
		launch: rating(SCALES.launch),
		braking: rating(SCALES.braking),
		offroad: rating(SCALES.offroad),
	};
}
