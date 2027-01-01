export type SkyId = "amanhecer" | "nuvens" | "deserto" | "garagem";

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

const DAWN: Triple = [1, 1, 1];
/** De trás e da direita de quem segue a estrada: a paisagem à frente fica iluminada, não na contraluz */
const BEHIND: Triple = [-0.574, 1, 0.819];

export const SKIES: Readonly<Record<SkyId, SkyDefinition>> = {
	amanhecer: {
		file: "dawn_4k",
		exposure: 0,
		sun: { color: [1, 0.6, 0.4], intensity: 4.5, from: DAWN },
		air: [0.42, 0.35, 0.47],
	},
	nuvens: {
		file: "nuvens",
		exposure: -0.1,
		sun: { color: [1, 0.92, 0.79], intensity: 6.5, from: BEHIND },
		air: [0.34, 0.38, 0.5],
	},
	/** A sala vista do meio dela: só as lâmpadas iluminam os carros */
	garagem: {
		file: "garagem",
		exposure: 0,
		sun: { color: [1, 1, 1], intensity: 0, from: DAWN },
		air: [0.21, 0.21, 0.21],
	},
	deserto: {
		file: "deserto",
		exposure: 0.1,
		sun: { color: [1, 0.8, 0.56], intensity: 7, from: BEHIND },
		air: [0.42, 0.45, 0.5],
	},
};
