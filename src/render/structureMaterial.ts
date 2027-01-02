import * as THREE from "three";
import { HAZE_GLSL } from "./haze";
import { LAMP_GLSL, tunnelUniforms } from "./tunnelLight";

/** Quanto da luz das lâmpadas o bloom espalha em volta delas */
const LAMP_HALO = 1;
/** Lado da foto do concreto (m) */
const CONCRETE_TILE = 4;

/** Pontes, túneis e guarda-corpos: concreto fotografado, aço e lâmpadas num material só, para cada trecho ser um desenho */
export function createStructureMaterial(uniforms: Record<string, THREE.IUniform>): THREE.MeshStandardMaterial {
	const material = new THREE.MeshStandardMaterial({ name: "structure", color: 0x77746c, roughness: 0.9 });
	material.customProgramCacheKey = () => "structure";
	material.onBeforeCompile = (shader) => {
		Object.assign(shader.uniforms, uniforms, { tunnelLamps: tunnelUniforms.tunnelLamps });
		shader.vertexShader = shader.vertexShader
			.replace(
				"#include <common>",
				/* glsl */ `
				#include <common>
				attribute vec2 structureCoord;
				attribute vec4 structureSection;
				attribute vec3 structureTrait;
				varying vec2 vCoord; // ao longo da via e em volta do perfil (m)
				varying vec4 vSection; // distância ao eixo, altura sobre a pista (m) e a normal nesses dois sentidos
				varying vec3 vTrait; // aço, luz própria e falta de luz do dia
				varying vec3 vStructureWorld;
				`,
			)
			.replace(
				"#include <begin_vertex>",
				/* glsl */ `
				#include <begin_vertex>
				vCoord = structureCoord;
				vSection = structureSection;
				vTrait = structureTrait;
				vStructureWorld = (modelMatrix * vec4(position, 1.0)).xyz;
				`,
			);
		shader.fragmentShader = shader.fragmentShader
			.replace(
				"#include <common>",
				/* glsl */ `
				#include <common>
				varying vec2 vCoord;
				varying vec4 vSection;
				varying vec3 vTrait;
				varying vec3 vStructureWorld;
				uniform sampler2D concreteColor;
				uniform sampler2D concreteSurface;
				uniform sampler2D macroMap;
				${HAZE_GLSL}
				${LAMP_GLSL}
				`,
			)
			.replace(
				"#include <color_fragment>",
				/* glsl */ `
				vec3 photo = vec3(0.5, 0.5, 0.9);
				#ifdef USE_ASPHALT
					vec2 tile = vCoord / ${CONCRETE_TILE.toFixed(1)};
					photo = texture2D(concreteSurface, tile).xyz;
					vec4 stains = texture2D(macroMap, vCoord / 48.0);
					vec3 concrete = texture2D(concreteColor, tile).rgb * mix(0.8, 1.3, stains.r);
					// escorridos da chuva: manchas compridas na vertical
					float runs = texture2D(macroMap, vec2(vCoord.x / 9.0, vCoord.y / 120.0)).a;
					float upright = vSection.x == 0.0 && vSection.y == 0.0 ? 1.0 : 1.0 - abs(vSection.w);
					concrete *= mix(1.0, smoothstep(0.2, 0.6, runs), 0.3 * upright * (1.0 - vTrait.z));
					// paredes do túnel: placas claras e lisas, com juntas, até a altura de um caminhão
					float wall = step(1.02, vSection.y) * step(vSection.y, 2.75) * step(vSection.z * sign(vSection.x), -0.9);
					vec2 joint = abs(vec2(mod(vCoord.x, 3.0) - 1.5, mod(vSection.y - 1.02, 0.865) - 0.4325));
					vec2 thin = fwidth(vec2(vCoord.x, vSection.y)) + 0.012;
					vec2 gap = smoothstep(vec2(1.5, 0.4325) - thin, vec2(1.5, 0.4325), joint) * 0.02 / thin;
					vec3 panel = vec3(0.52, 0.53, 0.5) * mix(0.8, 1.05, stains.r) * (1.0 - 0.7 * clamp(max(gap.x, gap.y), 0.0, 1.0));
					concrete = mix(concrete, panel, wall);
					photo = mix(photo, vec3(0.5, 0.5, 0.35), wall);
					vec3 steel = vec3(0.42, 0.43, 0.44) * mix(0.75, 1.1, stains.a);
					diffuseColor.rgb = mix(concrete, steel, vTrait.x);
				#endif
				`,
			)
			.replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(photo.z, 0.42, vTrait.x);")
			.replace("#include <metalnessmap_fragment>", "float metalnessFactor = 0.75 * vTrait.x;")
			.replace(
				"#include <normal_fragment_maps>",
				/* glsl */ `
				#ifdef USE_ASPHALT
				{
					// relevo da foto no plano da face, pelas derivadas da posição e da coordenada
					vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition);
					vec2 s0 = dFdx(vCoord), s1 = dFdy(vCoord);
					vec3 a = cross(q1, normal), b = cross(normal, q0);
					vec3 tangent = a * s0.x + b * s1.x;
					vec3 bitangent = a * s0.y + b * s1.y;
					float size = max(dot(tangent, tangent), dot(bitangent, bitangent));
					vec2 slope = (photo.xy * 2.0 - 1.0) * (1.0 - vTrait.x);
					if (size > 0.0) normal = normalize(normal + (tangent * slope.x + bitangent * slope.y) * inversesqrt(size));
				}
				#endif
				`,
			)
			.replace(
				"#include <lights_fragment_end>",
				/* glsl */ `
				#include <lights_fragment_end>
				if (vTrait.z > 0.0) {
					vec3 place = vec3(vCoord.x, vSection.y, vSection.x);
					vec3 facing = normalize(vec3(0.0, vSection.w, vSection.z) + vec3(0.0, 1e-4, 0.0));
					shelterLight(reflectedLight, material.diffuseColor, vTrait.z, lampLight(place, facing), 1.0);
				}
				totalEmissiveRadiance += vTrait.y * 7.0 * LAMP_COLOR;
				`,
			)
			.replace(
				"#include <opaque_fragment>",
				"#include <opaque_fragment>\ngl_FragColor.rgb = haze(gl_FragColor.rgb, vStructureWorld);\n" +
					`// luz espalhada no ar do túnel em volta das lâmpadas (ver \`lightHalo\`)\ngl_FragColor.a += vTrait.y * ${LAMP_HALO.toFixed(1)};`,
			);
	};
	return material;
}
