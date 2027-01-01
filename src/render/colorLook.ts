import * as THREE from "three";

/** Contraste (expoente) e saturação sobre o AgX, que sozinho lava as cores para não estourar os claros */
const CONTRAST = 1.16;
const SATURATION = 1.38;

/** Logo depois da curva do AgX; o acabamento entra antes desta linha */
const MARK = "color = AgXOutsetMatrix * color;";

/** Aplica o acabamento de cor ao AgX do Three.js, em todo shader compilado daqui em diante */
export function applyColorLook(): void {
	const chunk = THREE.ShaderChunk.tonemapping_pars_fragment;
	if (!chunk.includes(MARK)) throw new Error("O AgX do Three.js mudou: reveja src/render/colorLook.ts");
	THREE.ShaderChunk.tonemapping_pars_fragment = chunk.replace(
		MARK,
		/* glsl */ `color = pow( max( color, 0.0 ), vec3( ${CONTRAST.toFixed(3)} ) );
	color = mix( vec3( dot( color, vec3( 0.2126, 0.7152, 0.0722 ) ) ), color, ${SATURATION.toFixed(3)} );
	${MARK}`,
	);
}
