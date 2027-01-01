import { VEHICLE_DEFINITIONS } from "../vehicles";
import type { VehicleDefinition } from "../vehicles/types";

/** Carro do trânsito: a versão leve (`<modelo>.traffic.glb`) de um do catálogo. Provisórios, até haver modelos próprios */
export interface TrafficModel {
	readonly definition: VehicleDefinition;
	/** Altura do centro da carroceria acima da pista (m) */
	readonly height: number;
}

export const TRAFFIC_MODELS: readonly TrafficModel[] = [
	{ definition: VEHICLE_DEFINITIONS.bmw_f82, height: 0.66 },
	{ definition: VEHICLE_DEFINITIONS.mercedes_g63, height: 0.81 },
];

/** Pinturas (sRGB): nada claro, que some contra o céu do amanhecer */
export const TRAFFIC_COLORS = [0x7d8184, 0x54585c, 0x2c2f32, 0x101113, 0x1f3a63, 0x7a1518, 0x24402f, 0x5a3a22] as const;

/** Quantos carros há em volta do jogador */
export const TRAFFIC_LEVELS = {
	off: { name: "Sem trânsito", cars: 0 },
	leve: { name: "Leve", cars: 17 },
	normal: { name: "Normal", cars: 28 },
	intenso: { name: "Intenso", cars: 40 },
} as const;

export type TrafficLevel = keyof typeof TRAFFIC_LEVELS;
export const TRAFFIC_LEVEL_IDS = Object.keys(TRAFFIC_LEVELS) as TrafficLevel[];
