import * as THREE from "three";
import garage from "../../data/world/garage.json";
import { CAR_SHADOW_GLSL } from "./CarShadows";
import { MIRROR_GLSL, MirrorUniforms } from "./FloorReflection";

const { room } = garage;
const vec3 = (x: number, y: number, z: number) => `vec3(${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)})`;

/** Parte da luz do piso que não vem direto das lâmpadas: rebatida nas paredes, chega um pouco até embaixo do carro */
const BOUNCED = 0.14;

/** Quanto da luz chega a um ponto do piso com os carros em volta; o resto da sala não perde nada */
const CAR_SHADOWS = /* glsl */ `
	uniform sampler2D carShadows;
	${CAR_SHADOW_GLSL}

	bool isFloor(vec3 world, vec3 normal) { return world.y < 0.05 && normal.y > 0.5; }

	float carsOpenness(vec3 world) {
		return 1.0 - ${1 - BOUNCED} * carShadow(carShadows, world.xz);
	}
`;

/** O sol não entra na garagem: sem os mapas de sombra dele sobram texturas para o reflexo, e o piso custa menos */
const NO_SUN_SHADOWS = "#undef USE_SHADOWMAP\n";

/**
 * Materiais da sala: a luz das lâmpadas vem pronta, na cor do vértice (`tools/assets/build_garage.mjs`), e os carros
 * fazem sombra no piso (`CarShadows`). Os reflexos são os da vista do meio da sala, corrigidos para as paredes estarem no lugar.
 */
export function applyRoomLight(
	material: THREE.MeshStandardMaterial,
	carShadows: THREE.Texture,
	mirror: MirrorUniforms,
): void {
	material.vertexColors = true;
	material.customProgramCacheKey = () => "garage-room";
	material.onBeforeCompile = (shader) => {
		Object.assign(shader.uniforms, mirror, { carShadows: { value: carShadows } });
		shader.vertexShader = (NO_SUN_SHADOWS + shader.vertexShader)
			.replace("#include <common>", "#include <common>\nvarying vec3 vRoomWorld;")
			.replace(
				"#include <begin_vertex>",
				"#include <begin_vertex>\nvRoomWorld = (modelMatrix * vec4(position, 1.0)).xyz;",
			);
		shader.fragmentShader = (NO_SUN_SHADOWS + shader.fragmentShader)
			.replace("#include <lights_fragment_begin>", "#undef RE_Direct\n#include <lights_fragment_begin>")
			.replace("#include <common>", `#include <common>\nvarying vec3 vRoomWorld;\n${CAR_SHADOWS}\n${MIRROR_GLSL}`)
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
					bool isBelowCars = isFloor(vRoomWorld, inverseTransformDirection(nonPerturbedNormal, viewMatrix));
					float open = isBelowCars ? carsOpenness(vRoomWorld) : 1.0;
					iblIrradiance = vColor.rgb * ${garage.maxLight.toFixed(1)} * open;
					radiance *= open;
					if (isBelowCars) {
						// o carro esconde do piso o que há atrás dele na sala
						vec4 seen = carReflection(vRoomWorld, (normal - nonPerturbedNormal).xy, material.roughness);
						radiance = radiance * (1.0 - seen.a) + seen.rgb;
					}
				}
				`,
			);
	};
}
