import type { GarageView } from "../../../camera/GarageCamera";
import type { PartKind } from "../../../data/vehicles/parts";

export const LEVEL_NAMES = ["Original", "Rua", "Esportivo", "Corrida"] as const;

export const PARTS: Readonly<Record<PartKind, { name: string; hint: string; view: GarageView }>> = {
	exhaust: { name: "Escape", hint: "Mais potência, sem mudar o peso", view: "rear" },
	turbo: { name: "Turbo", hint: "Muita potência, com um pouco mais de peso na frente", view: "front" },
	engine: { name: "Comando e pistões", hint: "Mais potência, giro e velocidade máxima", view: "front" },
	brakes: { name: "Freios", hint: "Aguentam mais freadas seguidas", view: "wheel" },
	suspension: { name: "Molas e amortecedores", hint: "Carro mais firme e mais baixo", view: "wheel" },
	frontBar: { name: "Barra dianteira", hint: "Carro mais estável, mas ele vira menos", view: "front" },
	rearBar: { name: "Barra traseira", hint: "Ajuda o carro a girar na curva", view: "rear" },
	weight: { name: "Redução de peso", hint: "Acelera, freia e faz curvas melhor", view: "side" },
	transmission: { name: "Câmbio", hint: "Trocas de marcha mais rápidas", view: "side" },
	differential: { name: "Diferencial", hint: "Perde menos força entre o motor e as rodas", view: "rear" },
	tires: { name: "Pneus", hint: "Mais aderência. Os de corrida escorregam na areia", view: "wheel" },
	frontAero: { name: "Aerodinâmica dianteira", hint: "Segura a frente em alta velocidade", view: "front" },
	rearAero: {
		name: "Aerofólio",
		hint: "Segura a traseira em alta velocidade, mas a frente vira menos",
		view: "rear",
	},
};

export interface PartCategory {
	readonly name: string;
	readonly icon: string;
	readonly parts: readonly PartKind[];
}

/** Ícones de traço em 32 × 32 */
export const CATEGORIES: readonly PartCategory[] = [
	{
		name: "Motor",
		icon: "M8 12h4l2-3h7l2 3h3v4h3v7h-3v3H13l-3-3H8v-4H4v-4h4zM14 6h7M17.500 6v3",
		parts: ["exhaust", "turbo", "engine"],
	},
	{
		name: "Plataforma",
		icon: "M16 3v4M9 8h14M9 13l14-3M9 18l14-3M9 23l14-3M9 24h14M16 24v5",
		parts: ["brakes", "suspension", "frontBar", "rearBar", "weight"],
	},
	{
		name: "Transmissão",
		icon: "M7 6v20M16 6v20M25 6v10H7M7 6v0M16 6v0M25 6v0",
		parts: ["transmission", "differential"],
	},
	{
		name: "Pneus",
		icon: "M16 4a12 12 0 1 1 0 24 12 12 0 0 1 0-24ZM16 10.500a5.500 5.500 0 1 1 0 11 5.500 5.500 0 0 1 0-11ZM16 4v6.500M16 21.500V28M4 16h6.500M21.500 16H28",
		parts: ["tires"],
	},
	{
		name: "Aerodinâmica",
		icon: "M4 10h18a4 4 0 1 0-4-4M4 16h22M4 22h14a4 4 0 1 1-4 4",
		parts: ["frontAero", "rearAero"],
	},
];
