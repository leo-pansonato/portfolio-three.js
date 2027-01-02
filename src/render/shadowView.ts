import * as THREE from "three";

/** Folga do ângulo de visão: as sombras de longe são refeitas em quadros alternados (rad) */
const SLACK = THREE.MathUtils.degToRad(5);

/** O que a câmera vê, para não desenhar nos mapas de sombra o que faria sombra fora da imagem */
export const shadowView = {
	/** Posição dela (m) */
	shadowViewer: { value: new THREE.Vector3() },
	/** Para dentro da imagem, a partir das bordas esquerda e direita dela (unitários) */
	shadowLeft: { value: new THREE.Vector3() },
	shadowRight: { value: new THREE.Vector3() },
	/** Distância do ponto mais longe que uma cascata cobre, sobre a largura do mapa dela */
	shadowReach: { value: 1 },
};

const right = new THREE.Vector3();
const up = new THREE.Vector3();
const forward = new THREE.Vector3();

/** Chamar antes de desenhar as sombras, com a câmera já na pose do quadro */
export function updateShadowView(camera: THREE.PerspectiveCamera): void {
	const { shadowViewer, shadowLeft, shadowRight, shadowReach } = shadowView;
	camera.matrixWorld.extractBasis(right, up, forward);
	shadowViewer.value.setFromMatrixPosition(camera.matrixWorld);
	const high = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) / camera.zoom;
	const wide = high * camera.aspect;
	const angle = Math.min(Math.atan(wide) + SLACK, 0.49 * Math.PI);
	shadowLeft.value.copy(forward).multiplyScalar(-Math.sin(angle)).addScaledVector(right, Math.cos(angle));
	shadowRight.value.copy(forward).multiplyScalar(-Math.sin(angle)).addScaledVector(right, -Math.cos(angle));
	// a largura de uma cascata é ao menos a diagonal do fundo dela
	const diagonal = Math.hypot(high, wide);
	shadowReach.value = (1.1 * Math.hypot(1, diagonal)) / (2 * diagonal);
}

/**
 * Para o shader de sombra, na projeção da luz: `shadowUnseen(centro, raio, altura)` diz se a sombra de uma esfera que
 * está a até essa altura do chão passa longe de tudo o que a câmera vê nesta cascata
 */
export const SHADOW_VIEW_GLSL = /* glsl */ `
	uniform vec3 shadowViewer;
	uniform vec3 shadowLeft;
	uniform vec3 shadowRight;
	uniform float shadowReach;

	bool shadowUnseen(vec3 center, float radius, float height) {
		vec3 sun = vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
		vec3 from = center - shadowViewer;
		vec3 path = -sun * height / max(sun.y, 0.05);
		if (max(dot(from, shadowLeft), dot(from + path, shadowLeft)) < -radius) return true;
		if (max(dot(from, shadowRight), dot(from + path, shadowRight)) < -radius) return true;
		vec3 nearest = from + path * clamp(-dot(from, path) / dot(path, path), 0.0, 1.0);
		return length(nearest) > radius + shadowReach * 2.0 / projectionMatrix[0][0];
	}
`;
