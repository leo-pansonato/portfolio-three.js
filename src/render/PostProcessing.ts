import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { FXAAPass } from "three/addons/postprocessing/FXAAPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { Pass } from "three/addons/postprocessing/Pass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { SMAAPass } from "three/addons/postprocessing/SMAAPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { compileMaterials, Priority } from "./gpuWarmup";
import { acceptLightHalos } from "./lightHalo";

export type PostQuality = "baixa" | "media" | "alta";

/** Pós-processamento ligado/desligado e qualidade, lidos da URL */
export interface PostSettings {
	enabled: boolean;
	/** null = sem escolha na URL */
	quality: PostQuality | null;
}

interface QualityPreset {
	/** Amostras de MSAA no alvo HDR da cena (0 = sem MSAA) */
	msaaSamples: number;
	bloom: boolean;
	/** AA de tela depois do tone mapping; com MSAA não é necessário */
	antialias: "fxaa" | "smaa" | null;
}

const PRESETS: Record<PostQuality, QualityPreset> = {
	baixa: { msaaSamples: 0, bloom: false, antialias: "fxaa" },
	media: { msaaSamples: 4, bloom: true, antialias: null },
	alta: { msaaSamples: 4, bloom: true, antialias: "smaa" },
};

/** Bloom sobre a radiância linear antes do tone mapping (mesma escala da cena, sem exposição) */
const BLOOM = { strength: 0.08, radius: 0.3, threshold: 10 };

/** `?post=0` desliga; `?quality=baixa|media|alta` escolhe o preset */
export function readPostSettings(search: string): PostSettings {
	const params = new URLSearchParams(search);
	const quality = params.get("quality");
	return {
		enabled: params.get("post") !== "0",
		quality: quality === "baixa" || quality === "media" || quality === "alta" ? quality : null,
	};
}

/**
 * Cadeia de pós-processamento WebGL2: cena em alvo HDR linear → bloom (brilho alto e luzes de `lightHalo`) → OutputPass
 * (tone mapping e espaço de cor do renderer, aplicados só aqui), com MSAA 4× no alvo da cena
 * (como o canvas antes do pós) e SMAA/FXAA opcionais.
 * Acompanha o tamanho do renderer a cada quadro; dono dos alvos e materiais dos passes.
 */
export default class PostProcessing {
	readonly quality: PostQuality;
	private readonly composer: EffectComposer;
	private readonly passes: Pass[] = [];
	private readonly size = new THREE.Vector2();
	private readonly lastSize = new THREE.Vector2();

	constructor(
		private readonly renderer: THREE.WebGLRenderer,
		scene: THREE.Scene,
		camera: THREE.Camera,
		quality: PostQuality = "media",
	) {
		this.quality = quality;
		const preset = PRESETS[quality];
		renderer.getDrawingBufferSize(this.size);

		const target = new THREE.WebGLRenderTarget(this.size.x, this.size.y, {
			type: THREE.HalfFloatType,
			samples: preset.msaaSamples,
		});
		target.texture.name = "PostProcessing.cena";
		this.composer = new EffectComposer(renderer, target);

		this.addPass(new RenderPass(scene, camera));
		if (preset.bloom) {
			const bloom = new UnrealBloomPass(this.size, BLOOM.strength, BLOOM.radius, BLOOM.threshold);
			acceptLightHalos(bloom);
			this.addPass(bloom);
		}
		this.addPass(new OutputPass());
		if (preset.antialias === "smaa") this.addPass(new SMAAPass());
		else if (preset.antialias === "fxaa") this.addPass(new FXAAPass());

		this.syncSize();
	}

	/** Alvo em que a cena é desenhada (parte da chave dos shaders) */
	get sceneTarget(): THREE.WebGLRenderTarget {
		return this.composer.renderTarget1;
	}

	/**
	 * Compila os shaders dos passes, primeiro os que põem a imagem na tela: resolve quando `render` já pode ser
	 * chamado sem travar. O bloom fica de fora até `compileEffects`.
	 */
	async compileOutput(): Promise<void> {
		for (const pass of this.passes) if (pass instanceof UnrealBloomPass) pass.enabled = false;
		await Promise.all(
			this.passes.filter((pass) => pass.enabled).map((pass) => this.compilePass(pass, Priority.FIRST)),
		);
	}

	/** Compila e liga o bloom */
	async compileEffects(): Promise<void> {
		for (const pass of this.passes) {
			if (pass.enabled) continue;
			await this.compilePass(pass, Priority.NORMAL);
			pass.enabled = true;
		}
	}

	private compilePass(pass: Pass, priority: Priority): Promise<void> {
		if (pass instanceof OutputPass) this.selectOutputShader(pass);
		const materials = Object.values(pass)
			.flat()
			.filter((value): value is THREE.ShaderMaterial => value instanceof THREE.ShaderMaterial);
		return compileMaterials(
			this.renderer,
			materials,
			pass === this.passes.at(-1) ? null : this.sceneTarget,
			priority,
		);
	}

	/** O OutputPass só escolhe o tone mapping ao desenhar: aqui ele "desenha" num renderer que não faz nada */
	private selectOutputShader(pass: OutputPass): void {
		const { toneMapping, outputColorSpace, toneMappingExposure } = this.renderer;
		const nothing = () => {};
		const idle = { toneMapping, outputColorSpace, toneMappingExposure, setRenderTarget: nothing, clear: nothing };
		const target = this.sceneTarget;
		pass.render({ ...idle, render: nothing } as unknown as THREE.WebGLRenderer, target, target, 0, false);
	}

	private addPass(pass: Pass): void {
		this.passes.push(pass);
		this.composer.addPass(pass);
	}

	/** Ajusta os alvos se o tamanho do canvas mudou (sem alocação quando não mudou) */
	private syncSize(): void {
		const pixelRatio = this.renderer.getPixelRatio();
		this.renderer.getDrawingBufferSize(this.size);
		if (this.size.equals(this.lastSize)) return;
		this.lastSize.copy(this.size);
		this.composer.setPixelRatio(pixelRatio);
		this.composer.setSize(this.size.x / pixelRatio, this.size.y / pixelRatio);
	}

	/** Renderiza a cena com a cadeia de passes na tela */
	render(): void {
		this.syncSize();
		this.composer.render(0);
	}

	/** Libera alvos, materiais e texturas dos passes e do compositor */
	dispose(): void {
		for (const pass of this.passes) pass.dispose();
		this.passes.length = 0;
		this.composer.dispose();
	}
}
