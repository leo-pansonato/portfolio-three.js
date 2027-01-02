import * as THREE from "three";

/** Distância em que o cenário começa e termina de se fundir ao horizonte do céu (m) */
export const HAZE = { start: 200, end: 780 };
/** Brilho máximo (radiância) que o distante toma do céu: na direção do sol, o contraste da pista sumiria */
export const MAX_GLARE = 1.1;

function plainHorizon(): THREE.DataTexture {
	const texture = new THREE.DataTexture(new Uint8Array([150, 160, 178, 255]), 1, 1);
	texture.needsUpdate = true;
	return texture;
}

const plain = plainHorizon();

/** Céu desfocado (equiretangular linear) a que tudo o que é distante se funde; um cinza até o `Sky` chegar */
export const horizon: { value: THREE.Texture } = { value: plain };

/** Sem céu: volta ao cinza */
export function resetHorizon(): void {
	horizon.value = plain;
}

/** `haze(cor, ponto do mundo)`; o material precisa do uniforme `horizonMap` (o `horizon` daqui) e do `common` */
export const HAZE_GLSL = /* glsl */ `
	uniform sampler2D horizonMap;

	/** Cor do céu desfocado numa direção, até um brilho máximo */
	vec3 horizonColor(vec3 away, float brightest) {
		vec3 sky = textureLod(horizonMap, equirectUv(normalize(away)), 0.0).rgb;
		return sky * min(1.0, brightest / max(luminance(sky), 0.001));
	}

	vec3 haze(vec3 color, vec3 world) {
		vec3 away = world - cameraPosition;
		float amount = smoothstep(${Math.log(HAZE.start).toFixed(4)}, ${Math.log(HAZE.end).toFixed(4)}, log(length(away)));
		// perto, que é quase toda a tela, não há o que buscar no céu
		if (amount <= 0.0) return color;
		return mix(color, horizonColor(away, ${MAX_GLARE.toFixed(4)}), amount);
	}
`;
