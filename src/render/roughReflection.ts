import { ShaderChunk } from "three";

const RADIANCE = "radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );";

/**
 * Troca o reflexo do céu pela luz média dele, já calculada: em folhas e terra, ásperas, a imagem é a mesma, e cada ponto
 * economiza as leituras mais caras do mapa de iluminação.
 */
export function withRoughReflection(fragmentShader: string): string {
	return fragmentShader.replace(
		"#include <lights_fragment_maps>",
		ShaderChunk.lights_fragment_maps.replace(RADIANCE, "radiance += RECIPROCAL_PI * iblIrradiance;"),
	);
}
