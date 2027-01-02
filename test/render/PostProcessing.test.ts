import * as THREE from "three";
import { FXAAPass } from "three/addons/postprocessing/FXAAPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { Pass } from "three/addons/postprocessing/Pass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as gpuWarmup from "../../src/render/gpuWarmup";
import MotionBlurPass from "../../src/render/motion/MotionBlurPass";
import SceneMotion from "../../src/render/motion/SceneMotion";
import PostProcessing, { PostOptions, readPostSettings } from "../../src/render/PostProcessing";

describe("PostProcessing — parâmetros da URL", () => {
	it("ligado e sem escolha de qualidade por padrão; ?post=0 desliga; qualidade inválida é ignorada", () => {
		expect(readPostSettings("")).toEqual({ enabled: true, quality: null });
		expect(readPostSettings("?post=0")).toEqual({ enabled: false, quality: null });
		expect(readPostSettings("?quality=alta")).toEqual({ enabled: true, quality: "alta" });
		expect(readPostSettings("?quality=baixa&post=1")).toEqual({ enabled: true, quality: "baixa" });
		expect(readPostSettings("?quality=ultra")).toEqual({ enabled: true, quality: "ultra" });
		expect(readPostSettings("?quality=toString")).toEqual({ enabled: true, quality: null });
	});
});

describe("PostProcessing — cadeia de passes", () => {
	afterEach(() => vi.restoreAllMocks());

	/** De onde cada passe lê e onde escreve, num quadro */
	function trace(options: PostOptions, motion?: SceneMotion) {
		const log: string[] = [];
		const size = new THREE.Vector2(800, 400);
		const renderer = {
			getDrawingBufferSize: (target: THREE.Vector2) => target.copy(size),
			getRenderTarget: () => null,
			setRenderTarget: () => {},
		};
		for (const [name, type] of Object.entries({ cena: RenderPass, saída: OutputPass, bordas: FXAAPass })) {
			vi.spyOn(type.prototype as Pass, "render").mockImplementation(function (
				this: Pass,
				_renderer,
				write,
				read,
			) {
				log.push(`${name}: ${read.texture.name} → ${this.renderToScreen ? "tela" : write.texture.name}`);
			});
		}
		const camera = new THREE.PerspectiveCamera();
		const post = new PostProcessing(renderer as never, new THREE.Scene(), camera, options, motion);
		post.render();
		return { log, size, post };
	}

	it("a cena fica sempre no mesmo alvo, e a correção de bordas lê a imagem pronta", () => {
		const { log, post } = trace({ antialiasing: "fxaa", bloom: false, motionBlur: "off", lightShafts: "off" });
		const frame = [
			"cena: PostProcessing.cena → PostProcessing.pronta",
			"saída: PostProcessing.cena → PostProcessing.pronta",
			"bordas: PostProcessing.pronta → tela",
		];
		expect(log).toEqual(frame);
		post.render();
		expect(log).toEqual([...frame, ...frame]);
		post.dispose();
	});

	it("sem correção de bordas, a saída vai direto para a tela; os alvos acompanham o tamanho dela", () => {
		const { log, size, post } = trace({
			antialiasing: "msaa4",
			bloom: false,
			motionBlur: "off",
			lightShafts: "off",
		});
		expect(log.at(-1)).toBe("saída: PostProcessing.cena → tela");
		size.set(400, 200);
		post.render();
		expect([post.sceneTarget.width, post.sceneTarget.height]).toEqual([400, 200]);
		post.dispose();
	});

	it("com desfoque, a saída lê a cena borrada, e a profundidade só é guardada em movimento", async () => {
		const motion = new SceneMotion();
		const { log, post } = trace(
			{ antialiasing: "msaa4", bloom: false, motionBlur: "alta", lightShafts: "off" },
			motion,
		);
		expect(log.at(-1)).toBe("saída: PostProcessing.cena → tela");
		expect(post.sceneTarget.resolveDepthBuffer).toBe(false);
		vi.spyOn(gpuWarmup, "compileMaterials").mockResolvedValue();
		vi.spyOn(MotionBlurPass.prototype, "render").mockImplementation(() => {});
		await post.compileEffects();
		post.render();
		expect(log.at(-1)).toBe("saída: PostProcessing.cena → tela");
		motion.active = true;
		post.render();
		expect(log.at(-1)).toBe("saída: MotionBlurPass.cena → tela");
		expect(post.sceneTarget.resolveDepthBuffer).toBe(true);
		post.dispose();
	});
});
