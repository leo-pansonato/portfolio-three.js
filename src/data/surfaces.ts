/** O que um piso faz com o pneu. Valores de docs/planejamento-jogo/07 (Superfícies) */
export interface SurfaceMaterial {
	/** Aderência em relação ao asfalto seco (adimensional) */
	readonly grip: number;
	/** Resistência ao rolamento além da que o pneu já tem no asfalto (adimensional: força ÷ carga) */
	readonly rollingCoefficient: number;
	/** O quanto o piso treme o carro e faz barulho (0–1; 0 = asfalto liso) */
	readonly roughness: number;
	/** O quanto o piso é solto (0–1): em vez de borracha e fumaça, o pneu deixa sulco e levanta poeira */
	readonly looseness: number;
}

export const SURFACES = {
	asphalt: { grip: 1, rollingCoefficient: 0, roughness: 0, looseness: 0 },
	wornAsphalt: { grip: 0.93, rollingCoefficient: 0.002, roughness: 0.5, looseness: 0 },
	kerb: { grip: 0.9, rollingCoefficient: 0.002, roughness: 1, looseness: 0 },
	dirt: { grip: 0.55, rollingCoefficient: 0.04, roughness: 0.7, looseness: 0.8 },
	grass: { grip: 0.5, rollingCoefficient: 0.04, roughness: 0.6, looseness: 0.5 },
	forestFloor: { grip: 0.52, rollingCoefficient: 0.045, roughness: 0.75, looseness: 0.7 },
	looseSand: { grip: 0.45, rollingCoefficient: 0.12, roughness: 0.5, looseness: 1 },
	compactSand: { grip: 0.6, rollingCoefficient: 0.05, roughness: 0.6, looseness: 1 },
} as const satisfies Record<string, SurfaceMaterial>;

export type MutableMaterial = { -readonly [K in keyof SurfaceMaterial]: SurfaceMaterial[K] };

/** Copia o material de `from` para `to`, sem alocar */
export function copyMaterial(from: SurfaceMaterial, to: MutableMaterial): void {
	to.grip = from.grip;
	to.rollingCoefficient = from.rollingCoefficient;
	to.roughness = from.roughness;
	to.looseness = from.looseness;
}
