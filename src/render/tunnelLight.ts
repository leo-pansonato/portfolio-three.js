import * as THREE from "three";
import { LAMP_SPACING } from "../world/structures/Structures";

/** O túnel mais próximo do carro, em posições da cena: o que os carros consultam para saber se estão dentro dele */
export const tunnelUniforms = {
	/** Bocas: x, z e o sentido de quem entra, unitário; zeros = nenhum túnel por perto */
	tunnelMouths: { value: [new THREE.Vector4(), new THREE.Vector4()] },
	/** A via onde o carro está: x, z e o sentido dela, unitário */
	tunnelRoad: { value: new THREE.Vector4(0, 0, 1, 0) },
	/** Esse lugar: distância ao longo da via e altura da pista (m) */
	tunnelPlace: { value: new THREE.Vector2() },
	/** Carro do jogador: x, z na cena e para onde aponta, unitário; e as metades do comprimento e da largura dele (m) */
	tunnelCar: { value: new THREE.Vector4(0, 0, 1, 0) },
	tunnelCarSize: { value: new THREE.Vector2(2.3, 0.95) },
	/** Lâmpadas: distância ao eixo, altura sobre a pista, metade do comprimento e da largura (m) */
	tunnelLamps: { value: new THREE.Vector4(3, 6, 1, 0.2) },
};

/** Diz aos materiais onde está o carro do jogador, que faz sombra à luz das lâmpadas */
export function placeTunnelCar(
	position: Readonly<THREE.Vector3>,
	quaternion: Readonly<THREE.Quaternion>,
	size: Readonly<{ x: number; z: number }>,
): void {
	const { x, y, z, w } = quaternion;
	// +X do chassi no plano do piso
	const [forwardX, forwardZ] = [1 - 2 * (y * y + z * z), 2 * (x * z - w * y)];
	const length = Math.hypot(forwardX, forwardZ) || 1;
	tunnelUniforms.tunnelCar.value.set(position.x, position.z, forwardX / length, forwardZ / length);
	tunnelUniforms.tunnelCarSize.value.set(size.x / 2, size.z / 2);
}

const float = (value: number) => value.toFixed(4);

/** Luz das lâmpadas, para quem sabe o seu lugar na via: `lampLight(ponto, normal)` e `shelterLight(...)` */
export const LAMP_GLSL = /* glsl */ `
	uniform vec4 tunnelLamps;
	const float LAMP_SPACING = ${float(LAMP_SPACING)};
	const vec3 LAMP_COLOR = vec3(1.0, 0.92, 0.79);
	/** Luz que as lâmpadas mandam à pista, e a que o concreto devolve de todos os lados */
	const float LAMP_POWER = 105.0;
	const float LAMP_BOUNCE = 2.7;

	/** Irradiância das lâmpadas em volta; x ao longo da via, y altura e z distância ao eixo (m) */
	float lampLight(vec3 p, vec3 n) {
		float nearest = (floor(p.x / LAMP_SPACING + 0.5)) * LAMP_SPACING - p.x;
		float sum = 0.0;
		for (int i = -1; i <= 1; i++) {
			for (int side = -1; side <= 1; side += 2) {
				vec3 d = vec3(nearest + float(i) * LAMP_SPACING, tunnelLamps.y - p.y, float(side) * tunnelLamps.x - p.z);
				float r2 = dot(d, d) + 0.3;
				sum += max(dot(n, d), 0.0) * max(d.y, 0.0) / (r2 * r2);
			}
		}
		return LAMP_POWER * sum;
	}

	/**
	 * Troca a luz do dia pela das lâmpadas onde falta dia (shelter, 0–1)
	 * open: fração da luz devolvida pelo concreto que chega aqui
	 */
	void shelterLight(inout ReflectedLight light, vec3 diffuse, float shelter, float lamps, float open) {
		float day = 1.0 - shelter;
		light.directDiffuse *= day;
		light.directSpecular *= day;
		light.indirectDiffuse *= day;
		light.indirectSpecular *= day;
		light.directDiffuse += (shelter * lamps) * LAMP_COLOR * BRDF_Lambert(diffuse);
		light.indirectDiffuse += (shelter * LAMP_BOUNCE * open) * LAMP_COLOR * BRDF_Lambert(diffuse);
	}
`;

/**
 * O mesmo para o piso, com a sombra do carro do jogador: cada lâmpada projeta a dela, que corre quando ele passa.
 * `roadLamps(ponto, lugar no mundo, open)`
 */
export const ROAD_LAMP_GLSL = /* glsl */ `
	uniform vec4 tunnelRoad;
	uniform vec4 tunnelCar;
	uniform vec2 tunnelCarSize;

	/** Cobertura (0–1) de um retângulo de metades \`half_\` com borda suave */
	float covered(vec2 p, vec2 half_, float soft) {
		vec2 inside = smoothstep(vec2(-soft), vec2(soft), half_ - abs(p));
		return inside.x * inside.y;
	}

	float roadLamps(vec3 p, vec2 world, out float open) {
		vec2 away = world - tunnelCar.xy;
		vec2 ahead = tunnelCar.zw, right = vec2(-tunnelCar.w, tunnelCar.z);
		vec2 q = vec2(dot(away, ahead), dot(away, right));
		open = 1.0 - 0.8 * covered(q, tunnelCarSize, 0.55);
		float nearest = (floor(p.x / LAMP_SPACING + 0.5)) * LAMP_SPACING - p.x;
		float sum = 0.0;
		for (int i = -1; i <= 1; i++) {
			for (int side = -1; side <= 1; side += 2) {
				vec3 d = vec3(nearest + float(i) * LAMP_SPACING, tunnelLamps.y, float(side) * tunnelLamps.x - p.z);
				// para onde a luz vem, por metro de altura, nos eixos do carro
				vec2 lean = (d.x * tunnelRoad.zw + d.z * vec2(-tunnelRoad.w, tunnelRoad.z)) / d.y;
				lean = vec2(dot(lean, ahead), dot(lean, right));
				float body = covered(q + 0.5 * lean, tunnelCarSize, 0.14);
				float cabin = covered(q + 1.2 * lean + vec2(0.25, 0.0), tunnelCarSize * vec2(0.5, 0.8), 0.3);
				float r2 = dot(d, d);
				sum += (1.0 - max(body, cabin)) * d.y * d.y / (r2 * r2);
			}
		}
		return LAMP_POWER * sum;
	}
`;

/** Posição no mundo de um vértice de malha comum, para `applyTunnelLight` */
export const WORLD_POSITION = "(modelMatrix * vec4(position, 1.0)).xyz";

type Shader = Parameters<THREE.Material["onBeforeCompile"]>[0];

/**
 * Faz o material de um carro receber a luz do túnel: perde a do dia ao passar da boca e reflete as lâmpadas correndo
 * sobre a pintura e os vidros.
 * @param world expressão GLSL da posição do vértice no mundo
 * @param reflections false para quem só é visto de longe
 */
export function applyTunnelLight(shader: Shader, world: string, reflections = true): void {
	Object.assign(shader.uniforms, tunnelUniforms);
	shader.vertexShader = shader.vertexShader
		.replace("#include <common>", "#include <common>\nvarying vec3 vTunnelWorld;")
		.replace("#include <begin_vertex>", `#include <begin_vertex>\nvTunnelWorld = ${world};`);
	shader.fragmentShader = shader.fragmentShader
		.replace(
			"#include <common>",
			/* glsl */ `
			#include <common>
			varying vec3 vTunnelWorld;
			uniform vec4 tunnelMouths[2];
			uniform vec4 tunnelRoad;
			uniform vec2 tunnelPlace;
			${LAMP_GLSL}

			/** Falta de luz do dia num ponto do mundo */
			float tunnelShelter(vec2 p) {
				float inside = min(
					dot(p - tunnelMouths[0].xy, tunnelMouths[0].zw), dot(p - tunnelMouths[1].xy, tunnelMouths[1].zw)
				);
				return smoothstep(1.0, 34.0, inside);
			}

			/** O que uma superfície polida vê no teto: as lâmpadas, ou só o concreto */
			vec3 ceiling(vec3 p, vec3 direction, float rough) {
				// pista escura embaixo, paredes e teto claros
				vec3 seen = LAMP_COLOR * mix(0.07, 0.5, smoothstep(-0.25, 0.12, direction.y));
				if (direction.y < 0.05) return seen;
				float reach = (tunnelLamps.y - p.y) / direction.y;
				vec2 hit = p.xz + direction.xz * reach;
				vec2 blur = vec2(0.05 + 1.2 * rough * reach);
				vec2 away = vec2(abs(mod(hit.x + 0.5 * LAMP_SPACING, LAMP_SPACING) - 0.5 * LAMP_SPACING), abs(abs(hit.y) - tunnelLamps.x));
				vec2 cover = 1.0 - smoothstep(tunnelLamps.zw - blur, tunnelLamps.zw + blur, away);
				vec2 thin = tunnelLamps.zw / (tunnelLamps.zw + blur);
				return seen + LAMP_COLOR * 11.0 * cover.x * cover.y * thin.x * thin.y;
			}
			`,
		)
		.replace(
			"#include <lights_fragment_end>",
			/* glsl */ `
			#include <lights_fragment_end>
			float shelter = tunnelShelter(vTunnelWorld.xz);
			if (shelter > 0.0) {
				${reflections ? REFLECTED : "shelterLight(reflectedLight, material.diffuseContribution, shelter, 1.0, 0.8);"}
			}
			`,
		);
}

const REFLECTED = /* glsl */ `
	mat3 toRoad = transpose(mat3(
		vec3(tunnelRoad.z, 0.0, tunnelRoad.w), vec3(0.0, 1.0, 0.0), vec3(-tunnelRoad.w, 0.0, tunnelRoad.z)
	));
	vec3 inRoad = toRoad * (vTunnelWorld - vec3(tunnelRoad.x, tunnelPlace.y, tunnelRoad.y));
	inRoad.x += tunnelPlace.x;
	vec3 normalInRoad = toRoad * inverseTransformDirection(geometryNormal, viewMatrix);
	float open = 1.05 + 0.35 * normalInRoad.y;
	shelterLight(reflectedLight, material.diffuseContribution, shelter, lampLight(inRoad, normalInRoad), open);
	vec3 bounced = toRoad * inverseTransformDirection(reflect(-geometryViewDir, geometryNormal), viewMatrix);
	reflectedLight.indirectSpecular += shelter * ceiling(inRoad, bounced, material.roughness) * EnvironmentBRDF(
		geometryNormal, geometryViewDir, material.specularColorBlended, material.specularF90, material.roughness
	);
	#ifdef USE_CLEARCOAT
		clearcoatSpecularDirect *= 1.0 - shelter;
		clearcoatSpecularIndirect *= 1.0 - shelter;
		vec3 coatBounced = toRoad * inverseTransformDirection(reflect(-geometryViewDir, geometryClearcoatNormal), viewMatrix);
		clearcoatSpecularIndirect += shelter * ceiling(inRoad, coatBounced, material.clearcoatRoughness) * EnvironmentBRDF(
			geometryClearcoatNormal, geometryViewDir, material.clearcoatF0, material.clearcoatF90, material.clearcoatRoughness
		);
	#endif
`;
