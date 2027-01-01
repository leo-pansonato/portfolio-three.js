import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NIGHT_LAYER } from "../../src/render/layers";
import { compileMaterials, compileObject, Priority, uploadTextures } from "../../src/render/gpuWarmup";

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

	it("deixa de fora as malhas da madrugada, que já têm shader, e compila o pai sem os filhos", async () => {
		const { log, renderer } = createRenderer();
		const box = new THREE.Mesh(undefined, material("caixa"));
		const cover = new THREE.Mesh(undefined, material("madrugada"));
		cover.layers.set(NIGHT_LAYER);
		box.add(cover);
		const compile = vi.spyOn(renderer, "compileAsync");
		await compileObject(renderer, box, new THREE.Camera(), null, new THREE.Scene());
		expect(log).toEqual(["início caixa em tela", "fim caixa"]);
		expect(compile.mock.calls[0][0].children).toHaveLength(0);
		expect(box.children).toEqual([cover]);
	});

	it("o que é de fundo espera o resto, mesmo pedido antes; textura passa na frente dele e roda sozinha", async () => {
		const { log, renderer } = createRenderer();
		const mesh = (name: string) => new THREE.Mesh(undefined, material(name));
		const compile = (name: string, priority: Priority) =>
			compileObject(renderer, mesh(name), new THREE.Camera(), null, new THREE.Scene(), priority);
		const texture = new THREE.Texture();
		texture.name = "t";
		await Promise.all([
			...["a", "b", "c"].map((name) => compile(name, Priority.NORMAL)),
			...["fundo1", "fundo2"].map((name) => compile(name, Priority.BACKGROUND)),
			uploadTextures(renderer, [texture]),
		]);
		const upload = log.indexOf("textura t");
		expect(log.slice(0, upload).filter((line) => line.startsWith("fim"))).toHaveLength(3);
		expect(log.slice(0, upload).join()).not.toContain("fundo");
		expect(log.at(-1)).toContain("fundo");
	});

	it("uma falha rejeita quem pediu e não para a fila", async () => {
		const broken = material("ruim");
		const { log, renderer } = createRenderer(broken);
		await expect(compileMaterials(renderer, [broken], null)).rejects.toThrow("falhou");
		await compileMaterials(renderer, [material("bom")], null);
		expect(log).toContain("fim bom");
	});

	describe("imagem grande", () => {
		class Bitmap {
			constructor(
				readonly width: number,
				readonly height: number,
			) {}
		}
		afterEach(() => vi.unstubAllGlobals());

		/** Anota as linhas de cada faixa e se ela gera as reduções */
		function createUploader() {
			vi.stubGlobal("ImageBitmap", Bitmap);
			const sent: string[] = [];
			const known = new Set<unknown>();
			const gl = {
				pixelStorei: () => {},
				texSubImage2D: (...[, , , y, , rows]: number[]) => sent.push(`${y}+${rows}`),
				generateMipmap: () => sent.push("reduções"),
			};
			const renderer = {
				getContext: () => gl,
				state: { bindTexture: () => {}, unbindTexture: () => {} },
				properties: { has: (object: unknown) => known.has(object), get: () => ({}) },
				initTexture: (texture: THREE.Texture) => {
					sent.push(texture.source.dataReady ? "inteira" : "reserva");
					known.add(texture).add(texture.source);
				},
			};
			return { sent, known, gl, renderer: renderer as unknown as THREE.WebGLRenderer };
		}

		it("vai em faixas, com as reduções só na última; a pequena e a já enviada, de uma vez", async () => {
			const { sent, renderer } = createUploader();
			const texture = new THREE.Texture(new Bitmap(2048, 600) as never);
			await uploadTextures(renderer, [texture]);
			expect(sent).toEqual(["reserva", "0+256", "256+256", "512+88", "reduções"]);
			expect(texture.source.dataReady).toBe(true);

			sent.length = 0;
			await uploadTextures(renderer, [texture.clone(), new THREE.Texture(new Bitmap(64, 64) as never)]);
			expect(sent).toEqual(["inteira", "inteira"]);
		});

		it("para se a textura é descartada no meio", async () => {
			const { sent, known, gl, renderer } = createUploader();
			const texture = new THREE.Texture(new Bitmap(2048, 1024) as never);
			gl.texSubImage2D = () => {
				known.clear();
				return sent.push("faixa");
			};
			await uploadTextures(renderer, [texture]);
			expect(sent).toEqual(["reserva", "faixa"]);
		});
	});
});
