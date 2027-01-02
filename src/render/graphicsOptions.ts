import { isHandheld } from "../app/MobilePlatform";

/** Lado máximo das texturas do cenário (px); as maiores são reduzidas ao carregar */
export const TEXTURE_LEVELS = {
	baixa: { name: "Baixas", size: 512 },
	media: { name: "Médias", size: 1024 },
	alta: { name: "Altas", size: 4096 },
} as const;

/** Amostras do filtro anisotrópico: o chão visto de raspão continua nítido longe da câmera */
export const TEXTURE_FILTERS = {
	x1: { name: "Desligado", samples: 1 },
	x4: { name: "4x", samples: 4 },
	x8: { name: "8x", samples: 8 },
	x16: { name: "16x", samples: 16 },
} as const;

/** Lado de cada um dos quatro mapas de sombra (px) */
export const SHADOW_LEVELS = {
	baixa: { name: "Baixas", size: 1024 },
	media: { name: "Médias", size: 2048 },
	alta: { name: "Altas", size: 4096 },
} as const;

/** Até onde há sombra (m) */
export const SHADOW_DISTANCES = {
	curta: { name: "Curta", meters: 100 },
	media: { name: "Média", meters: 200 },
	longa: { name: "Longa", meters: 400 },
} as const;

/** Distâncias (m) em volta do carro; `amount` = fração das plantas baixas; `tufts` = tufos por moita */
export const VEGETATION_LEVELS = {
	baixa: { name: "Baixa", near: 40, far: 350, undergrowth: 32, amount: 0.45, tufts: 1 },
	media: { name: "Média", near: 55, far: 550, undergrowth: 50, amount: 0.7, tufts: 3 },
	alta: { name: "Alta", near: 75, far: 750, undergrowth: 70, amount: 1, tufts: 4 },
	ultra: { name: "Ultra", near: 110, far: 800, undergrowth: 95, amount: 1, tufts: 4 },
} as const;

/** `samples`: MSAA no alvo da cena; `screen`: correção na imagem pronta */
export const ANTIALIASING = {
	off: { name: "Desligada", samples: 0, screen: null },
	fxaa: { name: "FXAA", samples: 0, screen: "fxaa" },
	msaa2: { name: "MSAA 2x", samples: 2, screen: null },
	msaa4: { name: "MSAA 4x", samples: 4, screen: null },
	msaa4smaa: { name: "MSAA + SMAA", samples: 4, screen: "smaa" },
} as const;

/** Rastro do que está em movimento: leituras por ponto e lado do mapa de velocidade sobre o da imagem; null = sem */
export const MOTION_BLUR = {
	off: { name: "Desligado", quality: null },
	media: { name: "Médio", quality: { samples: 7, scale: 0.5 } },
	alta: { name: "Alto", quality: { samples: 13, scale: 1 } },
} as const;

/** Reflexo dos carros no piso da garagem: `scale` = lado da imagem espelhada sobre o da tela */
export const REFLECTIONS = {
	off: { name: "Desligados", scale: 0 },
	media: { name: "Médios", scale: 1 / 3 },
	alta: { name: "Altos", scale: 1 / 2 },
} as const;

/** Cada item da imagem que pesa no desempenho */
export interface GraphicsDetail {
	readonly textures: keyof typeof TEXTURE_LEVELS;
	readonly filter: keyof typeof TEXTURE_FILTERS;
	readonly vegetation: keyof typeof VEGETATION_LEVELS;
	readonly shadows: keyof typeof SHADOW_LEVELS;
	readonly shadowDistance: keyof typeof SHADOW_DISTANCES;
	readonly antialiasing: keyof typeof ANTIALIASING;
	readonly motionBlur: keyof typeof MOTION_BLUR;
	readonly reflections: keyof typeof REFLECTIONS;
	readonly bloom: boolean;
	/** Em telas de alta densidade, desenha em todos os pixels delas (até 2 por ponto) */
	readonly highDensity: boolean;
}

const DESKTOP_PRESETS = {
	baixa: {
		textures: "media",
		filter: "x4",
		vegetation: "baixa",
		shadows: "baixa",
		shadowDistance: "curta",
		antialiasing: "fxaa",
		motionBlur: "off",
		reflections: "off",
		bloom: false,
		highDensity: false,
	},
	media: {
		textures: "alta",
		filter: "x8",
		vegetation: "media",
		shadows: "media",
		shadowDistance: "media",
		antialiasing: "msaa4",
		motionBlur: "media",
		reflections: "media",
		bloom: true,
		highDensity: true,
	},
	alta: {
		textures: "alta",
		filter: "x16",
		vegetation: "alta",
		shadows: "alta",
		shadowDistance: "media",
		antialiasing: "msaa4",
		motionBlur: "alta",
		reflections: "alta",
		bloom: true,
		highDensity: true,
	},
	ultra: {
		textures: "alta",
		filter: "x16",
		vegetation: "ultra",
		shadows: "alta",
		shadowDistance: "longa",
		antialiasing: "msaa4smaa",
		motionBlur: "alta",
		reflections: "alta",
		bloom: true,
		highDensity: true,
	},
} as const satisfies Record<string, GraphicsDetail>;

export type GraphicsPreset = keyof typeof DESKTOP_PRESETS;

/** No celular, a Média abre mão do que mais esquenta a placa de vídeo; cada item continua disponível no menu */
const HANDHELD_MEDIUM: GraphicsDetail = {
	...DESKTOP_PRESETS.media,
	antialiasing: "msaa2",
	motionBlur: "off",
	highDensity: false,
};

/** Os níveis prontos deste aparelho */
export const GRAPHICS_PRESETS: Readonly<Record<GraphicsPreset, GraphicsDetail>> = isHandheld()
	? { ...DESKTOP_PRESETS, media: HANDHELD_MEDIUM }
	: DESKTOP_PRESETS;
export const GRAPHICS_PRESET_IDS = Object.keys(DESKTOP_PRESETS) as GraphicsPreset[];

/** Nível pronto que tem exatamente estes itens; `personalizada` se nenhum tem */
export function presetOf(detail: GraphicsDetail): GraphicsPreset | "personalizada" {
	const isSame = (preset: GraphicsDetail) =>
		(Object.keys(preset) as (keyof GraphicsDetail)[]).every((key) => preset[key] === detail[key]);
	return GRAPHICS_PRESET_IDS.find((id) => isSame(GRAPHICS_PRESETS[id])) ?? "personalizada";
}
