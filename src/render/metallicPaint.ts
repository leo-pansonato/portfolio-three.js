import type * as THREE from "three";

type Shader = Parameters<THREE.Material["onBeforeCompile"]>[0];

/** Lado de um grão de alumínio (m) e o quanto ele se inclina em relação à lataria (rad) */
const GRAIN = 0.0006;
const TILT = 0.075;
/** Aspereza da base a partir da qual a tinta é sólida, sem grãos: começa e termina de sumir */
const SOLID = [0.35, 0.6] as const;

const GRAINS = /* glsl */ `
	varying vec3 vPaintPlace; // posição na peça (m)

	/** Três números de -1 a 1 para cada casa da grade (Jarzynski e Olano, 2020) */
	vec3 grainAt(ivec3 cell) {
		uvec3 v = uvec3(cell) * 1664525u + 1013904223u;
		v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
		v ^= v >> 16u;
		v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
		return vec3(v >> 16u) / 32767.5 - 1.0;
	}
`;

/**
 * Pintura metálica: grãos de alumínio sob o verniz, cada um inclinado para um lado. Só tinta metálica de base lisa os
 * tem. Menores que um ponto da tela eles cintilariam: crescem um pouco com a distância e somem antes disso.
 */
export function applyMetallicPaint(shader: Shader): void {
	shader.vertexShader = shader.vertexShader
		.replace("#include <common>", "#include <common>\nvarying vec3 vPaintPlace;")
		.replace(
			"#include <begin_vertex>",
			"#include <begin_vertex>\nvPaintPlace = position * length(modelMatrix[0].xyz);",
		);
	shader.fragmentShader = shader.fragmentShader
		.replace("#include <common>", `#include <common>\n#ifdef USE_CLEARCOAT\n${GRAINS}\n#endif`)
		.replace(
			"#include <normal_fragment_maps>",
			/* glsl */ `
			#include <normal_fragment_maps>
			#ifdef USE_CLEARCOAT
			{
				vec3 place = vPaintPlace / ${GRAIN.toFixed(5)};
				// grãos por ponto da tela
				float crowd = log2(max(1.0, length(fwidth(place))));
				float amount = metalnessFactor * (1.0 - smoothstep(${SOLID[0].toFixed(2)}, ${SOLID[1].toFixed(2)}, roughnessFactor));
				amount *= 1.0 - smoothstep(1.4, 3.4, crowd);
				if (amount > 0.0) {
					float size = exp2(floor(crowd));
					vec3 grain = mix(grainAt(ivec3(floor(place / size))), grainAt(ivec3(floor(place / (2.0 * size)))), fract(crowd));
					normal = normalize(normal + ${TILT.toFixed(2)} * amount * grain);
				}
			}
			#endif
			`,
		);
}
