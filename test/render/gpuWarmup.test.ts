import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { compileMaterials, compileObject, uploadTextures } from "../../src/render/gpuWarmup";

/** Renderer que registra a ordem das chamadas; cada compilação leva 5 ms */
function createRenderer(failOn?: THREE.Material) {
	const log: string[] = [];
	let target: THREE.WebGLRenderTarget | null = null;
	const renderer = {
		getRenderTarget: () => target,
		setRenderTarget: (value: THREE.WebGLRenderTarget | null) => (target = value),
		compileAsync: async (mesh: THREE.Mesh) => {
			const { name } = mesh.material as THREE.Material;
			log.push(`início ${name} em ${target?.texture.name ?? "tela"}`);
			await new Promise((resolve) => setTimeout(resolve, 5));
			if (mesh.material === failOn) throw new Error("falhou");
			log.push(`fim ${name}`);
		},
		initTexture: (texture: THREE.Texture) => log.push(`textura ${texture.name}`),
	};
	return { log, renderer: renderer as unknown as THREE.WebGLRenderer };
}

const material = (name: string) => new THREE.MeshBasicMaterial({ name });

function createTarget(): THREE.WebGLRenderTarget {
	const target = new THREE.WebGLRenderTarget(1, 1);
	target.texture.name = "alvo";
	return target;
}

describe("gpuWarmup", () => {
	it("compila até três shaders por vez, no alvo pedido, e envia texturas só com a fila vazia", async () => {
		const { log, renderer } = createRenderer();
		const texture = new THREE.Texture();
		texture.name = "t";
		await Promise.all([
			compileMaterials(renderer, ["a", "b", "c", "d"].map(material), createTarget()),
			uploadTextures(renderer, [texture]),
		]);

		expect(log.slice(0, 3)).toEqual(["início a em alvo", "início b em alvo", "início c em alvo"]);
		expect(log.indexOf("início d em alvo")).toBeGreaterThan(log.indexOf("fim a"));
		expect(log.indexOf("fim d")).toBeGreaterThan(0);
		expect(log.at(-1)).toBe("textura t");
		expect(renderer.getRenderTarget()).toBeNull();
	});

	it("compila uma vez o material repetido entre malhas", async () => {
		const { log, renderer } = createRenderer();
		const shared = material("pintura");
		const group = new THREE.Group().add(new THREE.Mesh(undefined, shared), new THREE.Mesh(undefined, shared));
		await compileObject(renderer, group, new THREE.Camera(), null, new THREE.Scene());
		expect(log).toEqual(["início pintura em tela", "fim pintura"]);
	});

	it("uma falha rejeita quem pediu e não para a fila", async () => {
		const broken = material("ruim");
		const { log, renderer } = createRenderer(broken);
		await expect(compileMaterials(renderer, [broken], null)).rejects.toThrow("falhou");
		await compileMaterials(renderer, [material("bom")], null);
		expect(log).toContain("fim bom");
	});
});
