import * as THREE from "three";
import { HAZE, HAZE_GLSL, horizon, MAX_GLARE } from "./haze";
import { airLight, sunDirection } from "./sunDirection";

/** Distância (m) em que as serras saem da névoa do cenário próximo, e em que somem no céu */
const APPEAR = [900, 1500] as const;
const VANISH = [5000, 6350] as const;
/** Altura sobre o vale (m) em que a névoa do chão acaba */
const MIST = [0, 170] as const;
/** Ar entre a serra e a câmera: quanto do céu cobre a mais próxima e a mais distante */
const AIR = [0.16, 0.6] as const;

const range = ([start, end]: readonly [number, number]) => `${start.toFixed(1)}, ${end.toFixed(1)}`;

/**
 * Serras no horizonte: mata ou pedra conforme a inclinação, luz do sol e do céu, e o azul do ar por cima.
 * @param macroMap as manchas do piso
 */
export function createMountainMaterial(macroMap: THREE.IUniform): THREE.ShaderMaterial {
	return new THREE.ShaderMaterial({
		name: "mountains",
		uniforms: {
			macroMap,
			horizonMap: horizon,
			sunDirection: { value: sunDirection },
			sunLight: { value: airLight.sun },
			skyLight: { value: airLight.sky },
		},
		vertexShader: /* glsl */ `
			attribute float rise;
			attribute vec3 slopeColor;
			attribute vec3 rockColor;
			varying vec3 vWorld;
			varying vec3 vNormal;
			varying float vRise;
			varying vec3 vSlopeColor;
			varying vec3 vRockColor;

			void main() {
				vec4 world = modelMatrix * vec4(position, 1.0);
				vWorld = world.xyz;
				vNormal = normal;
				vRise = rise;
				vSlopeColor = slopeColor;
				vRockColor = rockColor;
				gl_Position = projectionMatrix * viewMatrix * world;
			}
		`,
		fragmentShader: /* glsl */ `
			#include <common>
			uniform sampler2D macroMap;
			uniform vec3 sunDirection;
			uniform vec3 sunLight;
			uniform vec3 skyLight;
			varying vec3 vWorld;
			varying vec3 vNormal;
			varying float vRise;
			varying vec3 vSlopeColor;
			varying vec3 vRockColor;
			${HAZE_GLSL}

			void main() {
				vec3 away = vWorld - cameraPosition;
				float distance_ = length(away);
				// daqui para perto quem aparece é o terreno de verdade
				if (distance_ < ${HAZE.end.toFixed(1)}) discard;
				// dele até a serra, só a névoa: sem ela, o céu de baixo do horizonte apareceria no vão
				// a base se funde à borda do terreno, que limita o brilho do céu; o alto, ao céu de verdade atrás dele
				float raised = smoothstep(${range(MIST)}, vRise);
				vec3 sky = mix(horizonColor(away, ${MAX_GLARE.toFixed(4)}), horizonColor(away, 1000.0), raised);
				float clear = raised * smoothstep(${range(APPEAR)}, distance_) * (1.0 - smoothstep(${range(VANISH)}, distance_));

				// ravinas: a foto das manchas do piso, esticada pela encosta
				vec4 folds = texture2D(macroMap, vWorld.xz / 512.0);
				vec4 detail = texture2D(macroMap, vec2(vWorld.x + vWorld.z, vWorld.z - vWorld.x) / 256.0);
				vec3 normal = normalize(vNormal + 0.9 * vec3(folds.r - 0.5, 0.0, folds.g - 0.5) + 0.6 * vec3(detail.b - 0.5, 0.0, detail.r - 0.5));
				float rocky = smoothstep(0.1, 0.3, 1.0 - normal.y + 0.12 * (detail.a - 0.5));
				vec3 albedo = mix(vSlopeColor, vRockColor, rocky) * (0.75 + 0.5 * folds.b);
				vec3 color = albedo * (sunLight * max(0.0, dot(normal, sunDirection)) + skyLight * (0.6 + 0.4 * normal.y));

				float air = mix(${AIR[0].toFixed(2)}, ${AIR[1].toFixed(2)}, smoothstep(1500.0, 5500.0, distance_));
				gl_FragColor = vec4(mix(sky, color, clear * (1.0 - air)), 1.0);
				#include <tonemapping_fragment>
				#include <colorspace_fragment>
			}
		`,
	});
}
