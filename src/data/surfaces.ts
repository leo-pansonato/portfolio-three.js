/** O que um piso faz com o pneu. Valores de docs/planejamento-jogo/07 (Superfícies) */
export interface SurfaceMaterial {
	/** Aderência em relação ao asfalto seco (adimensional) */
	readonly grip: number;
	/** Resistência ao rolamento além da que o pneu já tem no asfalto (adimensional: força ÷ carga) */
	readonly rollingCoefficient: number;
	/** O quanto o piso treme o carro e faz barulho (0–1; 0 = asfalto liso) */
	readonly roughness: number;
}

export const SURFACES = {
	asphalt: { grip: 1, rollingCoefficient: 0, roughness: 0 },
	wornAsphalt: { grip: 0.93, rollingCoefficient: 0.002, roughness: 0.5 },
	kerb: { grip: 0.9, rollingCoefficient: 0.002, roughness: 1 },
	compactSand: { grip: 0.6, rollingCoefficient: 0.05, roughness: 0.6 },
} as const satisfies Record<string, SurfaceMaterial>;

export type MutableMaterial = { -readonly [K in keyof SurfaceMaterial]: SurfaceMaterial[K] };

/** Copia o material de `from` para `to`, sem alocar */
export function copyMaterial(from: SurfaceMaterial, to: MutableMaterial): void {
	to.grip = from.grip;
	to.rollingCoefficient = from.rollingCoefficient;
	to.roughness = from.roughness;
}
