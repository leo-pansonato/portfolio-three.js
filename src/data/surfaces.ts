/** O que um piso faz com o pneu. Valores de docs/planejamento-jogo/07 (Superfícies) */
export interface SurfaceMaterial {
	/** Aderência em relação ao asfalto seco (adimensional) */
	readonly grip: number;
	/** Resistência ao rolamento além da que o pneu já tem no asfalto (adimensional: força ÷ carga) */
	readonly rollingCoefficient: number;
}

export const SURFACES = {
	asphalt: { grip: 1, rollingCoefficient: 0 },
	wornAsphalt: { grip: 0.93, rollingCoefficient: 0.002 },
	kerb: { grip: 0.9, rollingCoefficient: 0.002 },
	compactSand: { grip: 0.6, rollingCoefficient: 0.05 },
} as const satisfies Record<string, SurfaceMaterial>;
