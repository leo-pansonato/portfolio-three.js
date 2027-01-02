export type SkyId = "tarde" | "deserto" | "garagem";

type Triple = readonly [number, number, number];

interface SkyDefinition {
	/** Nome em `public/textures/sky`, compilado por `tools/assets/build_sky.mjs` */
	readonly file: string;
	/** Quanto clarear a imagem e a luz que vem dela (stops) */
	readonly exposure: number;
	/** Luz do sol: cor linear, intensidade e de onde vem */
	readonly sun: { readonly color: Triple; readonly intensity: number; readonly from: Triple };
	/** Luz que a fumaça e a poeira recebem do céu (radiância média, linear) */
	readonly air: Triple;
}

/**
 * De trás e da direita de quem segue a estrada: a paisagem à frente fica iluminada, não na contraluz. A 32° do chão,
 * mais alto que o sol das fotos (6°): mais baixo, a sombra das árvores cobriria a pista inteira.
 */
const BEHIND: Triple = [-0.574, 0.62, 0.819];

export const SKIES: Readonly<Record<SkyId, SkyDefinition>> = {
	tarde: {
		file: "tarde",
		exposure: 0.45,
		sun: { color: [1, 0.78, 0.53], intensity: 6, from: BEHIND },
		air: [0.34, 0.31, 0.33],
	},
	/** A sala vista do meio dela: só as lâmpadas iluminam os carros */
	garagem: {
		file: "garagem",
		exposure: 0,
		sun: { color: [1, 1, 1], intensity: 0, from: [1, 1, 1] },
		air: [0.21, 0.21, 0.21],
	},
	deserto: {
		file: "deserto",
		exposure: 0.1,
		sun: { color: [1, 0.7, 0.42], intensity: 6.5, from: BEHIND },
		air: [0.42, 0.45, 0.5],
	},
};
