import { SurfaceMaterial, SURFACES } from "../surfaces";
import type { SkyId } from "./skies";

/** Modelos compilados por `tools/assets/build_nature.mjs` */
export type NatureId =
	| "fir"
	| "tree"
	| "quiver"
	| "shrub"
	| "rooibos"
	| "fern"
	| "grass"
	| "mossRock"
	| "forestRock"
	| "boulder"
	| "stump";

/** Como uma espécie se espalha */
export interface ScatterRule {
	readonly model: NatureId;
	/** Lado do quadrado que recebe no máximo uma planta (m) */
	readonly spacing: number;
	/** Chance de um quadrado ter a planta, no meio de uma mancha (0–1) */
	readonly density: number;
	/** O quanto as manchas separam cheio de vazio (0 = igual em todo lugar, 1 = clareiras) */
	readonly clumping: number;
	/** Menor e maior tamanho, sobre o do modelo */
	readonly scale: readonly [number, number];
	/** Distância mínima até o fim do acostamento (m) */
	readonly clearance: number;
	/** Maior inclinação do terreno em que nasce (tangente) */
	readonly maxSlope: number;
	/** Tronco ou pedra que segura o carro, no tamanho do modelo (m); sem isto, o carro passa por cima */
	readonly solid?: { readonly radius: number; readonly height: number };
}

export interface BiomeDefinition {
	readonly name: string;
	/** Fator sobre a altura das serras, dos morros e da ondulação */
	readonly relief: readonly [number, number, number];
	/** Altura das maiores dunas (m); 0 = não há */
	readonly dunes: number;
	/** Altura das serras no horizonte (m) */
	readonly mountains: number;
	/** Piso fora da via */
	readonly ground: SurfaceMaterial;
	/** Areia que invade as bordas do asfalto e desgaste dele (0–1) */
	readonly road: { readonly sand: number; readonly worn: number };
	/** Árvores e pedras, vistas de longe; fazem parte do mundo, iguais em qualquer qualidade gráfica */
	readonly scatter: readonly ScatterRule[];
	/** Plantas baixas em volta da câmera: só enfeite */
	readonly undergrowth: readonly ScatterRule[];
	/**
	 * Chão fora da via: a foto em `public/textures/ground`, o fator sobre a cor dela, a terra nua dos barrancos, as
	 * encostas das serras ao longe e o fator sobre o cascalho do acostamento
	 */
	readonly soil: {
		readonly texture: string;
		readonly tint: readonly [number, number, number];
		readonly bare: readonly [number, number, number];
		readonly slopes: readonly [number, number, number];
		readonly verge: readonly [number, number, number];
	};
	readonly sky: SkyId;
}

const TREE = { clearance: 3, maxSlope: 0.7, clumping: 0.6 };
const ROCK = { clearance: 2, maxSlope: 0.9, clumping: 0.3 };
const LOW = { clearance: 0.3, maxSlope: 0.9 };

export const BIOMES = {
	campo: {
		name: "Campo",
		relief: [1, 1, 1],
		dunes: 0,
		mountains: 1000,
		ground: SURFACES.grass,
		road: { sand: 0, worn: 0 },
		scatter: [
			{
				...TREE,
				model: "tree",
				spacing: 15,
				density: 0.42,
				clumping: 1,
				scale: [1.5, 2.9],
				solid: { radius: 0.1, height: 1.5 },
			},
			{
				...ROCK,
				model: "mossRock",
				spacing: 24,
				density: 0.1,
				scale: [0.4, 1.3],
				solid: { radius: 0.9, height: 0.6 },
			},
		],
		undergrowth: [
			{ ...LOW, model: "grass", spacing: 0.6, density: 0.9, clumping: 0.35, scale: [1.8, 3.6], clearance: -0.9 },
			{ ...LOW, model: "shrub", spacing: 5, density: 0.3, clumping: 0.9, scale: [0.7, 1.4] },
		],
		soil: {
			texture: "leafy_grass",
			tint: [0.34, 0.64, 0.22],
			bare: [0.17, 0.125, 0.075],
			slopes: [0.075, 0.125, 0.035],
			verge: [0.6, 0.73, 0.74],
		},
		sky: "nuvens",
	},
	deserto: {
		name: "Deserto",
		relief: [0.9, 0.55, 0.7],
		dunes: 21,
		mountains: 1100,
		ground: SURFACES.looseSand,
		road: { sand: 0.7, worn: 0.7 },
		scatter: [
			{ ...TREE, model: "quiver", spacing: 26, density: 0.3, scale: [2, 4.2], solid: { radius: 0.1, height: 1 } },
			{
				...ROCK,
				model: "boulder",
				spacing: 22,
				density: 0.24,
				clumping: 0.9,
				scale: [0.35, 2.2],
				solid: { radius: 1.1, height: 1.5 },
			},
		],
		undergrowth: [
			{ ...LOW, model: "rooibos", spacing: 3.2, density: 0.34, clumping: 0.8, scale: [1.2, 2.6] },
			{ ...LOW, model: "grass", spacing: 1.7, density: 0.2, clumping: 1, scale: [1.2, 2.2] },
		],
		soil: {
			texture: "sandy_gravel_02",
			tint: [1, 0.8, 0.58],
			bare: [0.33, 0.19, 0.1],
			slopes: [0.4, 0.25, 0.13],
			verge: [0.95, 0.8, 0.62],
		},
		sky: "deserto",
	},
	floresta: {
		name: "Floresta",
		relief: [1, 1.25, 1.3],
		dunes: 0,
		mountains: 1400,
		ground: SURFACES.forestFloor,
		road: { sand: 0, worn: 0.35 },
		scatter: [
			{
				...TREE,
				model: "fir",
				spacing: 6.2,
				density: 0.72,
				scale: [1.1, 2.7],
				solid: { radius: 0.1, height: 2 },
			},
			{
				...TREE,
				model: "tree",
				spacing: 30,
				density: 0.25,
				scale: [1.4, 2.4],
				solid: { radius: 0.1, height: 1.5 },
			},
			{
				...ROCK,
				model: "forestRock",
				spacing: 19,
				density: 0.22,
				scale: [0.6, 2.2],
				solid: { radius: 0.65, height: 0.5 },
			},
			{
				...ROCK,
				model: "stump",
				spacing: 30,
				density: 0.2,
				scale: [0.8, 1.4],
				solid: { radius: 0.5, height: 0.3 },
			},
		],
		undergrowth: [
			{ ...LOW, model: "fern", spacing: 1.9, density: 0.55, clumping: 0.8, scale: [1, 2.3] },
			{ ...LOW, model: "grass", spacing: 1.1, density: 0.4, clumping: 0.9, scale: [1.3, 2.6] },
			{ ...LOW, model: "shrub", spacing: 6, density: 0.25, clumping: 0.7, scale: [0.6, 1.2] },
		],
		soil: {
			texture: "forrest_ground_01",
			tint: [0.36, 0.47, 0.22],
			bare: [0.13, 0.095, 0.065],
			slopes: [0.035, 0.07, 0.022],
			verge: [0.36, 0.45, 0.43],
		},
		sky: "nuvens",
	},
} as const satisfies Record<string, BiomeDefinition>;

export type BiomeId = keyof typeof BIOMES;
export const BIOME_IDS = Object.keys(BIOMES) as BiomeId[];

/** Uma paisagem fixa ou a viagem que passa por todas */
export const LANDSCAPE_IDS = ["jornada", ...BIOME_IDS] as const;
export type LandscapeId = (typeof LANDSCAPE_IDS)[number];
export const JOURNEY_NAME = "Viagem";
