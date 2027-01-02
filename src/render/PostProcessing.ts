import * as THREE from "three";
import { FXAAPass } from "three/addons/postprocessing/FXAAPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { Pass } from "three/addons/postprocessing/Pass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { SMAAPass } from "three/addons/postprocessing/SMAAPass.js";
import BloomPass from "./BloomPass";
import { compileMaterials, Priority } from "./gpuWarmup";
import {
	ANTIALIASING,
	GRAPHICS_PRESETS,
	GraphicsDetail,
	GraphicsPreset,
	LIGHT_SHAFTS,
	MOTION_BLUR,
} from "./graphicsOptions";
import LightShaftsPass, { SHAFTS_GLSL, ShaftsUniforms, SunShadows } from "./LightShaftsPass";
import MotionBlurPass from "./motion/MotionBlurPass";
import SceneMotion from "./motion/SceneMotion";

/** Pós-processamento ligado/desligado e qualidade, lidos da URL */
export interface PostSettings {
	enabled: boolean;
	/** null = sem escolha na URL */
	quality: GraphicsPreset | null;
}

/** O que muda a cadeia de passes */
export type PostOptions = Pick<GraphicsDetail, "antialiasing" | "bloom" | "motionBlur" | "lightShafts">;

/** Bloom sobre a radiância linear antes do tone mapping (mesma escala da cena, sem exposição) */
const BLOOM = { strength: 0.08, radius: 0.3, threshold: 10 };

/** Sem halo: enquanto o bloom compila, ou desligado */
const NO_HALO = new THREE.DataTexture(new Uint8Array(4), 1, 1);
NO_HALO.needsUpdate = true;

/** `?post=0` desliga; `?quality=baixa|media|alta|ultra` escolhe o preset */
export function readPostSettings(search: string): PostSettings {
	const params = new URLSearchParams(search);
	const quality = params.get("quality");
	return {
		enabled: params.get("post") !== "0",
		quality: quality && Object.hasOwn(GRAPHICS_PRESETS, quality) ? (quality as GraphicsPreset) : null,
	};
}

/**
 * Cadeia de pós-processamento WebGL2: cena em alvo HDR linear → bloom (brilho alto e luzes de `lightHalo`) → OutputPass
 * (tone mapping e espaço de cor do renderer, aplicados só aqui), com MSAA no alvo da cena
 * e SMAA/FXAA opcionais, sobre a imagem pronta. Sem o `EffectComposer`: os dois alvos dele são iguais, e a imagem
 * pronta ocuparia um HDR com MSAA e profundidade.
 * Acompanha o tamanho do renderer a cada quadro; dono dos alvos e materiais dos passes.
 */
export default class PostProcessing {
	/** Alvo em que a cena é desenhada (parte da chave dos shaders) */
	readonly sceneTarget: THREE.WebGLRenderTarget;
	/** Imagem já na cor da tela, quando ainda falta a correção de bordas */
	private readonly readyTarget: THREE.WebGLRenderTarget | null = null;
	private readonly passes: Pass[] = [];
	private readonly size = new THREE.Vector2();
	private readonly lastSize = new THREE.Vector2();
	private readonly output = new OutputPass();
	private readonly motionBlur: MotionBlurPass | null = null;
	private readonly shafts: LightShaftsPass | null = null;
	/** Os shaders do desfoque e dos feixes já compilaram */
	private effectsReady = false;

	constructor(
		private readonly renderer: THREE.WebGLRenderer,
		scene: THREE.Scene,
		camera: THREE.PerspectiveCamera,
		readonly options: PostOptions,
		/** O que se mexeu no quadro, atualizado por quem chama antes de `render` */
		private readonly motion = new SceneMotion(),
		/** De onde vêm os feixes de luz; null = sem eles */
		sunShadows: SunShadows | null = null,
	) {
		const { samples, screen } = ANTIALIASING[options.antialiasing];
		renderer.getDrawingBufferSize(this.size);

		this.sceneTarget = new THREE.WebGLRenderTarget(this.size.x, this.size.y, {
			type: THREE.HalfFloatType,
			samples,
			// ninguém lê a profundidade: juntar as amostras dela custava 0,35 ms em 1080p
			resolveDepthBuffer: false,
		});
		this.sceneTarget.texture.name = "PostProcessing.cena";
		const { quality } = MOTION_BLUR[options.motionBlur];
		const { quality: shaftsQuality } = LIGHT_SHAFTS[options.lightShafts];
		if (quality || shaftsQuality)
			this.sceneTarget.depthTexture = new THREE.DepthTexture(this.size.x, this.size.y, THREE.UnsignedIntType);
		if (quality) this.motionBlur = new MotionBlurPass(motion, quality, this.sceneTarget, camera);
		if (shaftsQuality && sunShadows)
			this.shafts = new LightShaftsPass(sunShadows, shaftsQuality, this.sceneTarget.depthTexture!, camera);

		this.passes.push(new RenderPass(scene, camera));
		if (options.bloom) {
			this.passes.push(new BloomPass(this.size, BLOOM.strength, BLOOM.radius, BLOOM.threshold));
		}
		this.passes.push(createHaloOutput(this.output, this.shafts?.uniforms));
		if (screen) {
			this.passes.push(screen === "smaa" ? createSmaa() : new FXAAPass());
			this.readyTarget = new THREE.WebGLRenderTarget(this.size.x, this.size.y, { depthBuffer: false });
			this.readyTarget.texture.name = "PostProcessing.pronta";
		}
		for (const pass of this.passes) pass.renderToScreen = pass === this.passes.at(-1);

		this.syncSize();
	}

	/**
	 * Compila os shaders dos passes, primeiro os que põem a imagem na tela: resolve quando `render` já pode ser
	 * chamado sem travar. O bloom fica de fora até `compileEffects`.
	 */
	async compileOutput(): Promise<void> {
		for (const pass of this.passes) if (pass instanceof BloomPass) pass.enabled = false;
		this.output.uniforms.haloMap.value = NO_HALO;
		await Promise.all(
			this.passes.filter((pass) => pass.enabled).map((pass) => this.compilePass(pass, Priority.FIRST)),
		);
	}

	/** Compila e liga o bloom, o desfoque de movimento e os feixes de luz */
	async compileEffects(): Promise<void> {
		const materials = [...(this.motionBlur?.materials ?? []), ...(this.shafts?.materials ?? [])];
		const compiling = materials.map(([material, target]) =>
			compileMaterials(this.renderer, [material], target, Priority.NORMAL),
		);
		for (const pass of this.passes) {
			if (pass.enabled) continue;
			await this.compilePass(pass, Priority.NORMAL);
			pass.enabled = true;
			if (pass instanceof BloomPass) this.output.uniforms.haloMap.value = pass.halo;
		}
		await Promise.all(compiling);
		this.effectsReady = true;
	}

	private compilePass(pass: Pass, priority: Priority): Promise<void> {
		if (pass instanceof OutputPass) this.selectOutputShader(pass);
		const materials = Object.values(pass)
			.flat()
			.filter((value): value is THREE.ShaderMaterial => value instanceof THREE.ShaderMaterial);
		return compileMaterials(
			this.renderer,
			materials,
			pass.renderToScreen ? null : pass === this.output ? this.readyTarget : this.sceneTarget,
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

	/** Ajusta os alvos se o tamanho do canvas mudou (sem alocação quando não mudou) */
	private syncSize(): void {
		this.renderer.getDrawingBufferSize(this.size);
		if (this.size.equals(this.lastSize)) return;
		this.lastSize.copy(this.size);
		const { x, y } = this.size;
		this.sceneTarget.setSize(x, y);
		this.readyTarget?.setSize(x, y);
		this.motionBlur?.setSize(x, y);
		this.shafts?.setSize(x, y);
		for (const pass of this.passes) pass.setSize(x, y);
	}

	/** Renderiza a cena com a cadeia de passes na tela */
	render(): void {
		this.syncSize();
		const { renderer, output, sceneTarget } = this;
		const ready = this.readyTarget ?? sceneTarget;
		const previous = renderer.getRenderTarget();
		const motionBlur = this.effectsReady && this.motion.active ? this.motionBlur : null;
		const shafts = this.effectsReady && this.shafts?.active ? this.shafts : null;
		if (!shafts) this.shafts?.clear();
		// juntar as amostras da profundidade custa: só quando alguém vai lê-la
		sceneTarget.resolveDepthBuffer = motionBlur !== null || shafts !== null;
		let source = sceneTarget;
		for (const pass of this.passes) {
			if (!pass.enabled) continue;
			pass.render(renderer, ready, source, 0, false);
			if (pass instanceof RenderPass) {
				shafts?.render(renderer);
				motionBlur?.render(renderer);
				if (motionBlur) source = motionBlur.output;
			}
			if (pass === output) source = ready;
		}
		renderer.setRenderTarget(previous);
	}

	/** Libera alvos, materiais e texturas dos passes e do compositor */
	dispose(): void {
		for (const pass of this.passes) pass.dispose();
		this.passes.length = 0;
		this.motionBlur?.dispose();
		this.shafts?.dispose();
		this.sceneTarget.depthTexture?.dispose();
		this.sceneTarget.dispose();
		this.readyTarget?.dispose();
	}
}

/** SMAA com as tabelas intermediárias em 8 bits por canal, como na técnica original; o Three.js usa 16 */
function createSmaa(): SMAAPass {
	const pass = new SMAAPass();
	const { _edgesRT, _weightsRT } = pass as unknown as Record<"_edgesRT" | "_weightsRT", THREE.WebGLRenderTarget>;
	for (const { texture } of [_edgesRT, _weightsRT]) texture.type = THREE.UnsignedByteType;
	return pass;
}

/** Faz o passe de saída somar os feixes de luz e o halo do bloom antes do tone mapping */
function createHaloOutput(output: OutputPass, shafts?: ShaftsUniforms): OutputPass {
	Object.assign(output.uniforms, shafts, { haloMap: { value: NO_HALO } });
	const { material } = output;
	if (shafts) {
		// o shader do Three.js é do WebGL 1, e os feixes leem ponto a ponto (WebGL 2)
		material.glslVersion = THREE.GLSL3;
		material.vertexShader = `#define attribute in\n#define varying out\n${material.vertexShader}`;
		material.fragmentShader =
			"#define varying in\n#define texture2D texture\n#define gl_FragColor outputColor\n" +
			material.fragmentShader.replace(
				"uniform sampler2D tDiffuse;",
				"out vec4 outputColor;\nuniform sampler2D tDiffuse;",
			);
	}
	material.fragmentShader = material.fragmentShader
		.replace(
			"uniform sampler2D tDiffuse;",
			`uniform sampler2D tDiffuse;\nuniform sampler2D haloMap;\n${shafts ? SHAFTS_GLSL : ""}`,
		)
		.replace(
			"gl_FragColor = texture2D( tDiffuse, vUv );",
			`
			gl_FragColor = texture2D( tDiffuse, vUv );
			${shafts ? "gl_FragColor.rgb = withShafts( gl_FragColor.rgb, vUv );" : ""}
			gl_FragColor.rgb += texture2D( haloMap, vUv ).rgb;
			`,
		);
	return output;
}
