/** Ajustes da direção, comuns a todos os carros */
export interface SteeringSettings {
	/** Fator sobre a rapidez com que o comando chega às rodas em velocidade */
	speed: number;
	/** Expoente do analógico: 1 = linear; acima disso, mais precisão perto do centro */
	stickCurve: number;
	/** Curso em volta do centro em que o analógico não vira (0–1) */
	deadzone: number;
}

export const DEFAULT_STEERING: Readonly<SteeringSettings> = { speed: 1, stickCurve: 1.5, deadzone: 0.1 };
