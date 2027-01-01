import * as THREE from "three";
import { HAZE_GLSL, horizon } from "./haze";
import type { PlantPart } from "./PlantModel";

/** Valores comuns a todas as plantas */
export const plantUniforms = {
	/** Ponto (x, z) e raio da onda que revela o cenário: as plantas crescem quando ela passa (m) */
	plantReveal: { value: new THREE.Vector3(0, 0, 1e6) },
	/** Tempo do vento (s) */
	plantTime: { value: 0 },
};

const ROOT = /* glsl */ `
	vec3 plantRoot = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
`;

/** Quadro de longe: gira em volta do eixo para quem olha (a câmera ou a luz da sombra) e escolhe a vista */
const BILLBOARD = /* glsl */ `
	uniform vec4 plantFrames; // primeira vista, vistas, colunas, linhas

	vec3 plantFront(vec3 root) {
		vec3 front = projectionMatrix[2][3] == -1.0
			? cameraPosition - root
			: vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
		front = transpose(mat3(instanceMatrix)) * vec3(front.x, 0.0, front.z);
		return normalize(vec3(front.x, 0.0, front.z));
	}

	vec2 plantFrameUv(vec3 front, vec2 uv) {
		float view = mod(floor(atan(front.z, front.x) / 6.2831853 * plantFrames.y + 0.5), plantFrames.y);
		float frame = plantFrames.x + view;
		vec2 corner = vec2(mod(frame, plantFrames.z), floor(frame / plantFrames.z));
		return (corner + uv) / plantFrames.zw;
	}
`;

const VERTEX_PARS = /* glsl */ `
	uniform vec4 plantFade; // começa a surgir, já surgiu, começa a sumir, já sumiu (m)
	uniform vec3 plantReveal;
	uniform float plantTime;
	uniform float plantSway;
	uniform float plantShade; // altura da base escurecida (m)
	varying vec3 vPlantWorld;
	varying vec3 vPlantFade; // surgimento, sumiço e tom
`;

const VERTEX = /* glsl */ `
	float plantAway = distance(plantRoot.xz, cameraPosition.xz);
	vPlantFade.x = smoothstep(plantFade.x, plantFade.y, plantAway);
	vPlantFade.y = smoothstep(plantFade.z, plantFade.w, plantAway);
	// o zero do mundo anda de 512 em 512 m: tom e vento não podem mudar com ele
	vec2 plantPlace = mod(plantRoot.xz, 512.0);
	vPlantFade.z = 0.82 + 0.3 * fract(dot(floor(plantPlace * 4.0), vec2(0.1373, 0.0719)));
	#if defined(PLANT_LEAVES) && !defined(PLANT_FAR)
	// perto do chão, umas folhas tapam a luz das outras
	vPlantFade.z *= mix(0.45, 1.0, smoothstep(0.0, plantShade, position.y));
	{
		vec2 phase = 6.2831853 * vec2(dot(plantPlace, vec2(9.0, 5.0)), dot(plantPlace, vec2(-31.0, 47.0))) / 512.0;
		float gust = 0.6 + 0.4 * sin(phase.x - 0.7 * plantTime);
		float flutter = sin(phase.y - 2.3 * plantTime + 1.7 * position.y) + 0.4 * sin(5.1 * plantTime + 3.0 * position.x);
		vec3 push = vec3(0.8, 0.0, 0.6) * plantSway * gust * (0.6 + flutter) * min(position.y * position.y, 2.0 * position.y);
		transformed += push * mat3(instanceMatrix) / dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz);
	}
	#endif
	float plantGrown = clamp((plantReveal.z - distance(plantRoot.xz, plantReveal.xy)) / (4.0 + 0.15 * plantReveal.z), 0.0, 1.0);
	transformed *= vPlantFade.x > 0.0 && vPlantFade.y < 1.0 ? plantGrown * (2.0 - plantGrown) : 0.0;
	vPlantWorld = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
`;

const FRAGMENT_PARS = /* glsl */ `
	varying vec3 vPlantWorld;
	varying vec3 vPlantFade;

	/** Ruído de gradiente intercalado (Jimenez): pontos bem espalhados na tela */
	float plantDither() {
		return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
	}
`;

/** Os níveis menores da imagem perdem folhas na média: o recorte afrouxa com a distância */
const KEEP_COVERAGE = /* glsl */ `
	vec2 texels = vMapUv * vec2(textureSize(map, 0));
	float level = 0.5 * log2(max(dot(dFdx(texels), dFdx(texels)), dot(dFdy(texels), dFdy(texels))));
	diffuseColor.a *= 1.0 + 0.15 * clamp(level, 0.0, 6.0);
`;

/** Como uma espécie é desenhada, no tamanho do modelo */
export interface PlantLook {
	/** Quanto o vento a desloca a 1 m do chão (m) */
	readonly sway: number;
	/** Altura até onde a base dela é mais escura (m) */
	readonly shade: number;
	/** Fator sobre a cor da foto */
	readonly tint: readonly [number, number, number];
}

/**
 * Material de uma parte, para malhas instanciadas; quem chama é dono dele
 * @param fade distâncias (m) em que começa a surgir, já surgiu, começa a sumir e já sumiu
 */
export function createPlantMaterial(part: PlantPart, fade: THREE.Vector4, look: PlantLook): THREE.MeshStandardMaterial {
	const material = part.material.clone();
	const { frames, leaves } = part;
	material.alphaToCoverage = leaves;
	if (leaves) material.color.setRGB(...look.tint);
	material.forceSinglePass = true;
	material.defines = {
		...material.defines,
		...(leaves && { PLANT_LEAVES: "" }),
		...(frames && { PLANT_FAR: "" }),
	};
	material.customProgramCacheKey = () => "plant";
	material.onBeforeCompile = (shader) => {
		Object.assign(shader.uniforms, plantUniforms, {
			horizonMap: horizon,
			plantFade: { value: fade },
			plantSway: { value: look.sway },
			plantShade: { value: look.shade },
			plantFrames: { value: frameVector(part) },
		});
		shader.vertexShader = shader.vertexShader
			.replace("#include <common>", `#include <common>\n${VERTEX_PARS}\n#ifdef PLANT_FAR\n${BILLBOARD}\n#endif`)
			.replace(
				"#include <beginnormal_vertex>",
				/* glsl */ `
				#include <beginnormal_vertex>
				${ROOT}
				#ifdef PLANT_FAR
					vec3 plantToward = plantFront(plantRoot);
					vec3 plantSide = vec3(plantToward.z, 0.0, -plantToward.x);
					// curva como a da copa: o sol acende um lado e o alto
					objectNormal = normalize(0.55 * plantToward + sign(position.x) * plantSide + vec3(0.0, 1.0 - 1.4 * uv.y, 0.0));
					vMapUv = plantFrameUv(plantToward, uv);
				#endif
				`,
			)
			.replace(
				"#include <begin_vertex>",
				/* glsl */ `
				#include <begin_vertex>
				#ifdef PLANT_FAR
					transformed = position.x * plantSide + vec3(0.0, position.y, 0.0);
				#endif
				${VERTEX}
				`,
			);
		shader.fragmentShader = shader.fragmentShader
			.replace("#include <common>", `#include <common>\n${HAZE_GLSL}\n${FRAGMENT_PARS}`)
			.replace(
				"#include <map_fragment>",
				/* glsl */ `
				// quem surge ocupa exatamente os pontos que quem some deixa
				float plantDot = plantDither();
				if (plantDot >= vPlantFade.x || plantDot < vPlantFade.y) discard;
				#include <map_fragment>
				diffuseColor.rgb *= vPlantFade.z;
				#ifdef PLANT_LEAVES
					${KEEP_COVERAGE}
				#endif
				`,
			)
			.replace(
				"#include <opaque_fragment>",
				"#include <opaque_fragment>\ngl_FragColor.rgb = haze(gl_FragColor.rgb, vPlantWorld);",
			);
		if (!leaves) return;
		shader.fragmentShader = shader.fragmentShader
			// as folhas recebem a mesma luz dos dois lados
			.replace(
				"#include <normal_fragment_begin>",
				THREE.ShaderChunk.normal_fragment_begin.replace("gl_FrontFacing ? 1.0 : - 1.0", "1.0"),
			)
			// um quadro de raspão refletiria o céu inteiro; folhas miúdas, não
			.replace(
				"#include <lights_physical_fragment>",
				"#include <lights_physical_fragment>\nmaterial.specularColor *= 0.3;\nmaterial.specularF90 = 0.04;",
			);
	};
	return material;
}

/** Sombra do quadro de longe, virado para a luz; quem chama é dono dele */
export function createFarShadowMaterial(part: PlantPart): THREE.MeshDepthMaterial {
	const material = new THREE.MeshDepthMaterial({ map: part.material.map, alphaTest: 0.4, side: THREE.DoubleSide });
	material.customProgramCacheKey = () => "plant-far";
	material.onBeforeCompile = (shader) => {
		shader.uniforms.plantFrames = { value: frameVector(part) };
		shader.vertexShader = shader.vertexShader
			.replace("#include <common>", `#include <common>\n${BILLBOARD}`)
			.replace(
				"#include <begin_vertex>",
				/* glsl */ `
			${ROOT}
			vec3 plantToward = plantFront(plantRoot);
			vMapUv = plantFrameUv(plantToward, uv);
			vec3 transformed = position.x * vec3(plantToward.z, 0.0, -plantToward.x) + vec3(0.0, position.y, 0.0);
			`,
			);
	};
	return material;
}

function frameVector({ frames }: PlantPart): THREE.Vector4 {
	return frames ? new THREE.Vector4(frames.first, frames.views, frames.columns, frames.rows) : new THREE.Vector4();
}
