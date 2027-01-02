import * as THREE from "three";
import { FADE_GLSL } from "./distanceFade";
import { HAZE_GLSL, horizon } from "./haze";
import { applyTunnelLight } from "./tunnelLight";

/** Primitivas de `tools/assets/build_traffic.mjs` */
export type TrafficPart = "paint" | "trim" | "glass" | "light" | "shadow";
/** Níveis de detalhe, do mais perto ao mais longe; a sombra é uma só */
export const TRAFFIC_DETAILS = ["near", "far", "mini"] as const;
export type TrafficDetail = (typeof TRAFFIC_DETAILS)[number];
/** Na tela pequena do celular, os níveis leves entram mais cedo: fração das distâncias de `TRAFFIC_FADE` */
export const HANDHELD_REACH = 0.65;
/** Distâncias da câmera em que cada nível começa a surgir, já surgiu, começa a sumir e já sumiu (m) */
export const TRAFFIC_FADE: TrafficFade = {
	near: [-2, -1, 42, 52],
	far: [42, 52, 120, 145],
	mini: [120, 145, 380, 500],
};

export type TrafficMaterials = Record<TrafficDetail, Record<TrafficPart, THREE.Material>>;
export type TrafficFade = Record<TrafficDetail, readonly [number, number, number, number]>;

/** As distâncias de `TRAFFIC_FADE` com as trocas mais perto; onde o trânsito some de vez não muda */
export function scaleTrafficFade(reach: number): TrafficFade {
	const { near, far, mini } = TRAFFIC_FADE;
	return {
		near: [near[0], near[1], reach * near[2], reach * near[3]],
		far: [reach * far[0], reach * far[1], reach * far[2], reach * far[3]],
		mini: [reach * mini[0], reach * mini[1], mini[2], mini[3]],
	};
}

/** Materiais do trânsito, para malhas instanciadas: um nível se funde ao outro, e o último some no ar antes de acabar */
export function createTrafficMaterials(distances: TrafficFade = TRAFFIC_FADE): TrafficMaterials {
	// como a dos veículos: só existe nos mapas de sombra
	const shadow = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
	const create = (detail: TrafficDetail) => {
		const fade = new THREE.Vector4(...distances[detail]);
		return {
			paint: fading(new THREE.MeshStandardMaterial({ metalness: 0.35, roughness: 0.32 }), fade),
			trim: fading(new THREE.MeshStandardMaterial({ metalness: 0.3, roughness: 0.5 }), fade),
			glass: fading(new THREE.MeshStandardMaterial({ metalness: 0.9, roughness: 0.06 }), fade),
			light: fading(new THREE.MeshBasicMaterial(), fade),
			shadow,
		};
	};
	return { near: create("near"), far: create("far"), mini: create("mini") };
}

function fading(material: THREE.Material, fade: THREE.Vector4): THREE.Material {
	if (material instanceof THREE.MeshStandardMaterial) material.vertexColors = true;
	material.customProgramCacheKey = () => "traffic";
	material.onBeforeCompile = (shader) => {
		Object.assign(shader.uniforms, { horizonMap: horizon, trafficFade: { value: fade } });
		shader.vertexShader = shader.vertexShader
			.replace(
				"#include <common>",
				"#include <common>\nuniform vec4 trafficFade;\nvarying vec2 vTrafficFade;\nvarying vec3 vTrafficWorld;",
			)
			.replace(
				"#include <begin_vertex>",
				/* glsl */ `
				#include <begin_vertex>
				mat4 trafficPlace = modelMatrix * instanceMatrix;
				float trafficAway = distance(trafficPlace[3].xyz, cameraPosition);
				vTrafficFade = vec2(
					smoothstep(trafficFade.x, trafficFade.y, trafficAway),
					smoothstep(trafficFade.z, trafficFade.w, trafficAway)
				);
				vTrafficWorld = (trafficPlace * vec4(position, 1.0)).xyz;
				`,
			);
		shader.fragmentShader = shader.fragmentShader
			.replace(
				"#include <common>",
				`#include <common>\n${HAZE_GLSL}\n${FADE_GLSL}\nvarying vec2 vTrafficFade;\nvarying vec3 vTrafficWorld;`,
			)
			.replace(
				"#include <color_fragment>",
				"if (hiddenByFade(vTrafficFade.x, vTrafficFade.y)) discard;\n#include <color_fragment>",
			)
			.replace(
				"#include <opaque_fragment>",
				"#include <opaque_fragment>\ngl_FragColor.rgb = haze(gl_FragColor.rgb, vTrafficWorld);",
			);
		if (material instanceof THREE.MeshStandardMaterial)
			applyTunnelLight(shader, "(modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz", false);
	};
	return material;
}
