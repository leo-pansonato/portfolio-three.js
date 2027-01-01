import * as THREE from "three";
import { describe, expect, it } from "vitest";
import BloomPass from "../../src/render/BloomPass";
import { withRoughReflection } from "../../src/render/roughReflection";

describe("trechos do three trocados para economizar", () => {
	it("folhas e terra usam a luz média no lugar do reflexo", () => {
		const code = withRoughReflection("#include <lights_fragment_maps>");
		expect(code).toContain("RECIPROCAL_PI * iblIrradiance");
		expect(code).not.toContain(
			"radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );",
		);
	});

	it("o desfoque aos pares dá a mesma gaussiana", () => {
		const bloom = new BloomPass(new THREE.Vector2(64, 64), 0.1, 0.3, 10);
		for (const { uniforms, defines } of bloom.separableBlurMaterials) {
			const weights = uniforms.gaussianCoefficients.value as number[];
			expect(defines.KERNEL_RADIUS).toBe(weights.length);
			const image = Array.from({ length: weights.length + 1 }, (_, i) => Math.sin(1.7 * i) ** 2);
			const sample = (x: number) => THREE.MathUtils.lerp(image[Math.floor(x)], image[Math.ceil(x)], x % 1);
			let [all, paired] = [0, 0];
			for (let i = 1; i < weights.length; i++) all += weights[i] * image[i];
			for (let i = 1; i < weights.length; i += 2) {
				const far = weights[i + 1] ?? 0;
				paired += (weights[i] + far) * sample(i + far / (weights[i] + far));
			}
			expect(paired).toBeCloseTo(all, 10);
		}
		bloom.dispose();
	});
});
