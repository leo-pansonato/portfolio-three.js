import * as THREE from "three";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { describe, expect, it } from "vitest";
import { acceptLightHalos } from "../../src/render/lightHalo";
import { cloneVehicleMaterial, unifyShaderVariant } from "../../src/render/shaderVariants";

/** Shader e valor do halo que o three veria ao compilar o material */
function compile(material: THREE.Material) {
	const { vertexShader, fragmentShader } = THREE.ShaderLib.physical;
	const shader = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader, fragmentShader };
	material.onBeforeCompile(shader as never, null as never);
	return { code: shader.fragmentShader, halo: shader.uniforms.lightHalo, key: material.customProgramCacheKey() };
}

describe("lightHalo", () => {
	it("a luz usa o mesmo shader dos outros materiais do veículo; só o valor do halo muda", () => {
		const body = new THREE.MeshPhysicalMaterial();
		unifyShaderVariant(body);
		const halo = { value: 0 };
		const light = compile(cloneVehicleMaterial(body, halo));
		const plain = compile(body);
		expect([light.code, light.key]).toEqual([plain.code, plain.key]);
		expect(plain.halo.value).toBe(0);
		halo.value = 3;
		expect([light.halo.value, plain.halo.value]).toEqual([3, 0]);
	});

	it("os trechos do three em que a marca se apoia existem", () => {
		expect(THREE.ShaderChunk.opaque_fragment).toContain("gl_FragColor = vec4( outgoingLight, diffuseColor.a )");
		expect(compile(cloneVehicleMaterial(new THREE.MeshPhysicalMaterial())).code).toContain("gl_FragColor.a +=");
		const bloom = new UnrealBloomPass(new THREE.Vector2(64, 64), 1, 0, 1);
		acceptLightHalos(bloom);
		expect(bloom.materialHighPassFilter.fragmentShader).toContain("texel.a - 1.0");
		bloom.dispose();
	});
});
