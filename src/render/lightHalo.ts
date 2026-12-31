import * as THREE from "three";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";

type Shader = Parameters<THREE.Material["onBeforeCompile"]>[0];

/** Quanto da cor do material o bloom espalha em volta dele, além do que já passa do limiar de brilho (0 = nada) */
export interface LightHalo {
	value: number;
}

const NO_HALO: LightHalo = { value: 0 };

/**
 * Deixa um material opaco dizer ao bloom que é uma fonte de luz. O limiar é pela luminância, e o vermelho só passaria
 * dele estourado, quase branco; a marca vai no alfa da imagem HDR (1 + halo), que os opacos não usam. O que passar na
 * frente (vidro, fumaça, outra peça) encobre a marca como encobre a luz.
 */
export function applyLightHalo(shader: Shader, halo: LightHalo = NO_HALO): void {
	shader.uniforms.lightHalo = halo;
	shader.fragmentShader = shader.fragmentShader
		.replace("#include <common>", "#include <common>\nuniform float lightHalo;")
		.replace("#include <opaque_fragment>", "#include <opaque_fragment>\ngl_FragColor.a += lightHalo;");
}

/**
 * Brilho máximo (radiância) com que o céu e os reflexos entram no bloom. O sol passa de mil: sem limite, o halo dele
 * cobre a pista inteira.
 */
const MAX_GLARE = 2;

/**
 * Limita o halo do que passa do limiar de brilho e faz o bloom aceitar também o que `applyLightHalo` marcou; chamar antes
 * de compilar o passe
 */
export function acceptLightHalos(bloom: UnrealBloomPass): void {
	const filter = bloom.materialHighPassFilter;
	filter.fragmentShader = filter.fragmentShader.replace(
		"gl_FragColor = mix( outputColor, texel, alpha );",
		"gl_FragColor = mix( outputColor, texel, alpha );\n" +
			`gl_FragColor.rgb *= min( 1.0, ${MAX_GLARE.toFixed(1)} / max( v, 1.0 ) );\n` +
			"gl_FragColor.rgb += texel.rgb * max( texel.a - 1.0, 0.0 );",
	);
}
