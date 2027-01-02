import { random } from "../../core/random";
import { BiomeDefinition, BIOMES, NatureId, ScatterRule } from "../../data/biomes/biomes";
import { SCATTER_SYSTEM } from "../randomSystems";
import BiomeMap, { createBiomeBlend, stage } from "./BiomeMap";

/** Uma planta ou pedra no lugar dela */
export interface Plant {
	readonly model: NatureId;
	/** Sorteio de 0 a 1 que escolhe a variante do modelo e o tom */
	readonly variant: number;
	/** Posição no mundo (m) */
	readonly x: number;
	readonly y: number;
	readonly z: number;
	readonly scale: number;
	/** Giro em torno do eixo vertical (rad) */
	readonly turn: number;
	/** Tronco ou pedra que segura o carro (m); null = passa por cima */
	readonly solid: { readonly radius: number; readonly height: number } | null;
}

/** O que o espalhamento pergunta ao terreno */
export interface PlantingGround {
	/** Altura (m; NaN onde não há chão) e inclinação do terreno em (x, z) */
	height(x: number, z: number, slope: { x: number; z: number }): number;
	/** Areia de duna (0–1), onde nada cria raiz */
	sand(x: number, z: number): number;
	/** Distância até o fim do acostamento (m; negativa sobre a via); Infinity longe da estrada */
	roadClearance(x: number, z: number): number;
}

/** Tamanho das manchas de vegetação (m) */
const PATCH = 70;

/** Ruído suave de 0 a 1, com manchas de `PATCH` metros */
function patches(seed: number, system: number, x: number, z: number): number {
	const u = x / PATCH;
	const v = z / PATCH;
	const i = Math.floor(u);
	const j = Math.floor(v);
	const a = stage(u - i, 0, 1);
	const b = stage(v - j, 0, 1);
	const near = random(seed, system, i, j, 0) * (1 - a) + random(seed, system, i + 1, j, 0) * a;
	const far = random(seed, system, i, j + 1, 0) * (1 - a) + random(seed, system, i + 1, j + 1, 0) * a;
	return near * (1 - b) + far * b;
}

/**
 * Espalha as plantas de um quadrado do mundo. Cada uma depende só da semente e do quadradinho dela: o resultado é o
 * mesmo em qualquer ordem e ao lado de qualquer vizinho.
 * @param kind árvores e pedras, ou plantas baixas
 * @param minX canto do quadrado (m): entram as plantas que têm o pé dentro dele
 * @param amount fração das plantas (0–1): com menos, ficam sempre as mesmas
 */
export function scatter(
	seed: number,
	biomes: BiomeMap,
	kind: "scatter" | "undergrowth",
	minX: number,
	minZ: number,
	size: number,
	ground: PlantingGround,
	amount = 1,
): Plant[] {
	const plants: Plant[] = [];
	const blend = createBiomeBlend();
	const slope = { x: 0, z: 0 };
	biomes.at(minX + size / 2, blend);
	const here = blend.from === blend.to || blend.t >= 1 ? [blend.from] : [blend.from, blend.to];
	for (const biome of here) {
		const definition: BiomeDefinition = BIOMES[biome];
		const rules: readonly ScatterRule[] = definition[kind];
		for (let index = 0; index < rules.length; index++) {
			const rule = rules[index];
			const { model, spacing, solid } = rule;
			// cada regra de cada paisagem sorteia à parte
			const system = SCATTER_SYSTEM + ruleNumber(biome, kind, index);
			for (let i = Math.floor(minX / spacing) - 1; i * spacing < minX + size; i++) {
				for (let j = Math.floor(minZ / spacing) - 1; j * spacing < minZ + size; j++) {
					const x = (i + random(seed, system, i, j, 1)) * spacing;
					const z = (j + random(seed, system, i, j, 2)) * spacing;
					if (x < minX || z < minZ || x >= minX + size || z >= minZ + size) continue;
					const chance = random(seed, system, i, j, 3) / amount;
					if (chance >= rule.density) continue;
					const patch = patches(seed, system, x, z);
					let density = rule.density * (1 - rule.clumping + rule.clumping * stage(patch, 0.35, 0.62));
					biomes.at(x, blend);
					if (blend.from !== blend.to)
						density *= biome === blend.to ? stage(blend.t, 0.35, 1) : 1 - stage(blend.t, 0, 0.65);
					density *= 1 - ground.sand(x, z);
					if (chance >= density || ground.roadClearance(x, z) < rule.clearance) continue;
					const y = ground.height(x, z, slope);
					if (Number.isNaN(y)) continue;
					if (slope.x * slope.x + slope.z * slope.z > rule.maxSlope * rule.maxSlope) continue;
					const [small, large] = rule.scale;
					const grown = random(seed, system, i, j, 4);
					const scale = small + (large - small) * grown * grown;
					plants.push({
						model,
						variant: random(seed, system, i, j, 5),
						x,
						y,
						z,
						scale,
						turn: 2 * Math.PI * random(seed, system, i, j, 6),
						solid: solid ? { radius: solid.radius * scale, height: solid.height * scale } : null,
					});
				}
			}
		}
	}
	return plants;
}

/** Número fixo de cada regra: a ordem das paisagens e das regras no catálogo faz parte do mundo */
function ruleNumber(biome: keyof typeof BIOMES, kind: "scatter" | "undergrowth", index: number): number {
	const base = { campo: 0, deserto: 16, floresta: 32 }[biome];
	return base + (kind === "scatter" ? 0 : 8) + index;
}
