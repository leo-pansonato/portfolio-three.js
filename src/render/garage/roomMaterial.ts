import * as THREE from "three";
import garage from "../../data/world/garage.json";

/** Carros que escurecem a sala em volta deles, no máximo: um por vaga */
export const MAX_SHADED_CARS = garage.bays.length;

/** Caixas que representam os carros: do mundo para os eixos de cada uma, e metade das medidas (m; 0 = sem carro) */
export interface ShadedCars {
	readonly carBoxes: { readonly value: THREE.Matrix4[] };
	readonly carHalves: { readonly value: THREE.Vector3[] };
}

export function createShadedCars(): ShadedCars {
	return {
		carBoxes: { value: Array.from({ length: MAX_SHADED_CARS }, () => new THREE.Matrix4()) },
		carHalves: { value: Array.from({ length: MAX_SHADED_CARS }, () => new THREE.Vector3()) },
	};
}

const { room } = garage;
const vec3 = (x: number, y: number, z: number) => `vec3(${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)})`;

/**
 * Parte da luz que uma caixa tira de um ponto com normal `n`: a soma exata dos ângulos das arestas das faces voltadas
 * para ele (fórmula de Lambert para polígonos). Vale com a caixa toda à frente da superfície, como um carro no piso.
 */
const BOX_OCCLUSION = /* glsl */ `
	uniform mat4 carBoxes[${MAX_SHADED_CARS}];
	uniform vec3 carHalves[${MAX_SHADED_CARS}];

	float edgeLight(vec3 a, vec3 b, vec3 n) {
		vec3 side = cross(a, b);
		return acos(clamp(dot(a, b), -1.0, 1.0)) * dot(side, n) * inversesqrt(max(dot(side, side), 1e-8));
	}

	float faceLight(vec3 center, vec3 u, vec3 v, vec3 n) {
		vec3 a = normalize(center - u - v), b = normalize(center + u - v);
		vec3 c = normalize(center + u + v), d = normalize(center - u + v);
		return abs(edgeLight(a, b, n) + edgeLight(b, c, n) + edgeLight(c, d, n) + edgeLight(d, a, n));
	}

	float carsOpenness(vec3 world, vec3 n) {
		float open = 1.0;
		for (int i = 0; i < ${MAX_SHADED_CARS}; i++) {
			vec3 h = carHalves[i];
			if (h.x == 0.0) continue;
			vec3 p = (carBoxes[i] * vec4(world, 1.0)).xyz;
			// longe, o que a caixa tira não se vê
			vec3 away = max(abs(p) - h, 0.0);
			float fade = 1.0 - smoothstep(6.0, 16.0, dot(away, away));
			if (fade == 0.0) continue;
			vec3 m = mat3(carBoxes[i]) * n;
			vec3 s = sign(p);
			vec3 facing = step(h, abs(p));
			float blocked = 0.0;
			if (facing.x > 0.0) blocked += faceLight(vec3(s.x * h.x, 0.0, 0.0) - p, vec3(0.0, h.y, 0.0), vec3(0.0, 0.0, h.z), m);
			if (facing.y > 0.0) blocked += faceLight(vec3(0.0, s.y * h.y, 0.0) - p, vec3(h.x, 0.0, 0.0), vec3(0.0, 0.0, h.z), m);
			if (facing.z > 0.0) blocked += faceLight(vec3(0.0, 0.0, s.z * h.z) - p, vec3(h.x, 0.0, 0.0), vec3(0.0, h.y, 0.0), m);
			open *= 1.0 - fade * clamp(blocked / 6.2832, 0.0, 1.0);
		}
		return open;
	}
`;

/**
 * Materiais da sala: a luz das lâmpadas vem pronta, na cor do vértice (`tools/assets/build_garage.mjs`), e os carros a
 * escurecem em volta deles. Os reflexos são os da vista do meio da sala, corrigidos para as paredes estarem no lugar.
 */
export function applyRoomLight(material: THREE.MeshStandardMaterial, cars: ShadedCars): void {
	material.vertexColors = true;
	material.customProgramCacheKey = () => "garage-room";
	material.onBeforeCompile = (shader) => {
		Object.assign(shader.uniforms, cars);
		shader.vertexShader = shader.vertexShader
			.replace("#include <common>", "#include <common>\nvarying vec3 vRoomWorld;")
			.replace(
				"#include <begin_vertex>",
				"#include <begin_vertex>\nvRoomWorld = (modelMatrix * vec4(position, 1.0)).xyz;",
			);
		shader.fragmentShader = shader.fragmentShader
			.replace("#include <common>", `#include <common>\nvarying vec3 vRoomWorld;\n${BOX_OCCLUSION}`)
			// a cor do vértice é luz, não tinta
			.replace("#include <color_fragment>", "")
			.replace(
				"#include <envmap_physical_pars_fragment>",
				THREE.ShaderChunk.envmap_physical_pars_fragment.replace(
					"reflectVec = inverseTransformDirection( reflectVec, viewMatrix );",
					/* glsl */ `
					reflectVec = inverseTransformDirection(reflectVec, viewMatrix);
					{
						// onde o raio bate na sala, visto do ponto em que os reflexos foram calculados
						vec3 safe = reflectVec + vec3(equal(reflectVec, vec3(0.0))) * 1e-4;
						vec3 exits = max((${vec3(room.x[0], 0, room.z[0])} - vRoomWorld) / safe, (${vec3(room.x[1], room.height, room.z[1])} - vRoomWorld) / safe);
						reflectVec = normalize(vRoomWorld + reflectVec * max(0.0, min(min(exits.x, exits.y), exits.z)) - ${vec3(0, 1, 0)});
					}
					`,
				),
			)
			.replace(
				"#include <lights_fragment_maps>",
				/* glsl */ `
				#include <lights_fragment_maps>
				{
					float open = carsOpenness(vRoomWorld, inverseTransformDirection(nonPerturbedNormal, viewMatrix));
					iblIrradiance = vColor.rgb * ${garage.maxLight.toFixed(1)} * open;
					radiance *= open;
				}
				`,
			);
	};
}
