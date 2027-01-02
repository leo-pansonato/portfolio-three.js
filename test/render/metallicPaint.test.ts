import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { applyMetallicPaint } from "../../src/render/metallicPaint";

/** Shader do three com os grãos, como o renderizador o entrega ao gancho do material */
function patched() {
	const { vertexShader, fragmentShader } = THREE.ShaderLib.physical;
	const shader = { vertexShader, fragmentShader, uniforms: {} } as Parameters<typeof applyMetallicPaint>[0];
	applyMetallicPaint(shader);
	return shader;
}

describe("pintura metálica", () => {
	it("os grãos entram na normal da base, e o verniz continua liso por cima", () => {
		const { fragmentShader } = patched();
		const grains = fragmentShader.indexOf("grainAt(ivec3(floor(place / size)))");
		expect(grains).toBeGreaterThan(fragmentShader.indexOf("#include <normal_fragment_maps>"));
		expect(grains).toBeLessThan(fragmentShader.indexOf("#include <lights_physical_fragment>"));
		const patch = fragmentShader.slice(fragmentShader.indexOf("vec3 place = vPaintPlace"), grains);
		expect(patch).not.toContain("clearcoatNormal");
	});

	it("o vértice passa a posição sem depender do verniz, que o three só informa ao fragmento", () => {
		const { vertexShader } = patched();
		expect(vertexShader).toContain("vPaintPlace = position");
		expect(vertexShader).not.toContain("USE_CLEARCOAT");
	});
});
