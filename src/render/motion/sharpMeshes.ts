import type * as THREE from "three";

/** Malha que confere a profundidade da imagem no próprio shader, pelo uniforme `depthMap` */
export type SharpMesh = THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;

/**
 * Efeitos finos (faíscas, folhas) que o desfoque de movimento transformaria em manchas: quando ele está ligado, são
 * desenhados depois. Quem cria um efeito o põe aqui e o tira ao descartá-lo.
 */
export const sharpMeshes = new Set<SharpMesh>();

/** Para o shader de fragmento desses efeitos: `hidden()` diz se algo da imagem está na frente */
export const HIDDEN_GLSL = /* glsl */ `
	uniform sampler2D depthMap; // o que já está na imagem, quando o alvo não traz a profundidade

	bool hidden() {
		return texelFetch(depthMap, ivec2(gl_FragCoord.xy) % textureSize(depthMap, 0), 0).r < gl_FragCoord.z;
	}
`;
