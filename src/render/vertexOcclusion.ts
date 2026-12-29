import * as THREE from "three";

/** Intensidade da oclusão assada nos veículos (0 = desligada, 1 = como calculada); `?ao=0` desliga para comparar */
export const vehicleOcclusion = { value: 1 };

/** Fração da luz ambiente que chega ao ponto mais fechado, rebatida pelas superfícies em volta */
const BOUNCE = 0.35;

type ShaderHook = THREE.Material["onBeforeCompile"];

/**
 * Aplica a oclusão ambiente que tools/assets assa por vértice (`_ao`, 1 = céu livre): escurece só a luz indireta,
 * no que a própria carroceria cobre — caixas de roda, frestas, interior. A luz direta segue com os mapas de sombra.
 * Quem usa num material que já tem gancho chama isto dentro dele.
 */
export const applyVertexOcclusion: ShaderHook = (shader) => {
	shader.uniforms.vehicleOcclusion = vehicleOcclusion;
	shader.vertexShader = shader.vertexShader
		.replace("#include <common>", "#include <common>\nattribute float _ao;\nvarying float vOcclusion;")
		.replace("#include <begin_vertex>", "#include <begin_vertex>\nvOcclusion = _ao;");
	shader.fragmentShader = shader.fragmentShader
		.replace("#include <common>", "#include <common>\nuniform float vehicleOcclusion;\nvarying float vOcclusion;")
		.replace(
			"#include <aomap_fragment>",
			/* glsl */ `
			{
				// os raios só contam o céu: o que rebate dentro da cabine e das caixas de roda entra como piso
				float open = mix(${BOUNCE.toFixed(2)}, 1.0, saturate(vOcclusion));
				float visible = mix(1.0, open, vehicleOcclusion);
				// superfície clara rebate luz dentro da fresta: escurece menos (ajuste de Jiménez et al., 2016)
				vec3 albedo = diffuseColor.rgb;
				vec3 bounced = ((visible * (2.0404 * albedo - 0.3324) - 4.7951 * albedo + 0.6417) * visible
					+ 2.7552 * albedo + 0.6903) * visible;
				reflectedLight.indirectDiffuse *= max(vec3(visible), bounced);
				float facing = saturate(dot(geometryNormal, geometryViewDir));
				// espelho e cromo mostram o que está à frente deles, não a média do hemisfério
				float polished = 1.0 - smoothstep(0.03, 0.2, material.roughness);
				float reflection = computeSpecularOcclusion(facing, visible, material.roughness);
				reflectedLight.indirectSpecular *= mix(reflection, 1.0, polished);
				#ifdef USE_CLEARCOAT
					clearcoatSpecularIndirect *= computeSpecularOcclusion(facing, visible, material.clearcoatRoughness);
				#endif
			}
			`,
		);
};
