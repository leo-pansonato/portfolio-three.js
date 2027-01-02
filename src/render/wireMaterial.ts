import * as THREE from "three";
import { HAZE_GLSL, horizon } from "./haze";

/** Espessura de um fio (m), e onde ele começa e acaba de sumir ao longe (m) */
const THICKNESS = 0.018;
const FADE = { start: 130, end: 320 };

/** Fios da rede elétrica: linhas de um ponto, que perdem força na medida em que o fio de verdade é mais fino que isso */
export function createWireMaterial(): THREE.ShaderMaterial {
	return new THREE.ShaderMaterial({
		name: "wires",
		uniforms: { horizonMap: horizon, screenHeight: { value: 1080 } },
		vertexShader: /* glsl */ `
			uniform float screenHeight; // (px)
			varying float vStrength;
			varying vec3 vWorld;

			void main() {
				vec4 world = modelMatrix * vec4(position, 1.0);
				vWorld = world.xyz;
				gl_Position = projectionMatrix * viewMatrix * world;
				float pixels = ${THICKNESS.toFixed(3)} * projectionMatrix[1][1] * 0.5 * screenHeight / gl_Position.w;
				float far = smoothstep(${FADE.start.toFixed(1)}, ${FADE.end.toFixed(1)}, gl_Position.w);
				vStrength = gl_Position.w > 0.0 ? min(1.0, 1.3 * pixels) * (1.0 - far) : 1.0;
			}
		`,
		fragmentShader: /* glsl */ `
			#include <common>
			varying float vStrength;
			varying vec3 vWorld;
			${HAZE_GLSL}

			void main() {
				gl_FragColor = vec4(haze(vec3(0.035, 0.036, 0.04), vWorld), vStrength);
			}
		`,
		transparent: true,
		depthWrite: false,
		// sem tocar no alfa, que o bloom lê como halo
		blending: THREE.CustomBlending,
		blendSrc: THREE.SrcAlphaFactor,
		blendDst: THREE.OneMinusSrcAlphaFactor,
		blendSrcAlpha: THREE.ZeroFactor,
		blendDstAlpha: THREE.OneFactor,
	});
}
