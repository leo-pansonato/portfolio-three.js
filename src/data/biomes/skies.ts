export type SkyId = "amanhecer" | "campo" | "deserto" | "floresta";

interface SkyDefinition {
	/** Nome em `public/textures/sky`, compilado por `tools/assets/build_sky.mjs` */
	readonly file: string;
	/** Quanto clarear a imagem e a luz que vem dela (stops) */
	readonly exposure: number;
	/** Luz do sol: cor linear e intensidade; a direção é a mesma em todos */
	readonly sun: { readonly color: readonly [number, number, number]; readonly intensity: number };
}

export const SKIES: Readonly<Record<SkyId, SkyDefinition>> = {
	amanhecer: { file: "dawn_4k", exposure: 0, sun: { color: [0.9216, 0.4179, 0.2747], intensity: 5 } },
	campo: { file: "campo", exposure: -0.9, sun: { color: [1, 0.84, 0.64], intensity: 5 } },
	deserto: { file: "deserto", exposure: -0.8, sun: { color: [1, 0.74, 0.46], intensity: 6 } },
	floresta: { file: "floresta", exposure: -0.9, sun: { color: [1, 0.96, 0.88], intensity: 3.2 } },
};
