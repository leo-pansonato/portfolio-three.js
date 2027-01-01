import * as THREE from "three";
import { compileMaterials, withTarget } from "./gpuWarmup";
import { createFullscreenMaterial, drawToTarget } from "./imageTexture";

/** Partes internas do PMREMGenerator que permitem compilar os shaders dele antes do uso (three 0.182) */
interface PmremInternals {
	_setSize(cubeSize: number): void;
	_allocateTargets(): THREE.WebGLRenderTarget;
	_equirectMaterial: THREE.Material;
	_ggxMaterial: THREE.Material;
	_pingPongRenderTarget: THREE.WebGLRenderTarget;
}

const MIX_SHADER = /* glsl */ `
	uniform sampler2D from;
	uniform sampler2D to;
	uniform float amount;
	varying vec2 vUv;
	void main() {
		gl_FragColor = mix(textureLod(from, vUv, 0.0), textureLod(to, vUv, 0.0), amount);
	}
`;

/**
 * Filtra céus equiretangulares no mapa de iluminação da cena (PMREM) e mistura dois deles. O mapa da cena existe desde o
 * começo, ainda vazio: ele faz parte da chave dos shaders iluminados, que assim podem compilar enquanto o céu baixa.
 */
export default class EnvironmentFilter {
	/** Mapa de iluminação da cena */
	readonly target: THREE.WebGLRenderTarget;
	private readonly generator: THREE.PMREMGenerator;
	private readonly internals: PmremInternals;
	private readonly mixer = createFullscreenMaterial(MIX_SHADER, {
		from: { value: null as THREE.Texture | null },
		to: { value: null as THREE.Texture | null },
		amount: { value: 0 },
	});
	private compiled: Promise<unknown> | null = null;

	/** @param width largura dos equiretangulares que serão filtrados (px) */
	constructor(
		private readonly renderer: THREE.WebGLRenderer,
		width: number,
	) {
		this.generator = new THREE.PMREMGenerator(renderer);
		this.internals = this.generator as unknown as PmremInternals;
		this.internals._setSize(width / 4);
		this.target = this.internals._allocateTargets();
	}

	/** Compila os shaders do filtro; `filter` faz isso se ninguém fez antes */
	compile(): Promise<unknown> {
		return (this.compiled ??= this.compileOnce());
	}

	private compileOnce(): Promise<unknown> {
		const { renderer, target, internals } = this;
		withTarget(renderer, target, () => this.generator.compileEquirectangularShader());
		return compileMaterials(renderer, [internals._equirectMaterial, internals._ggxMaterial, this.mixer], target);
	}

	/** Mapa de iluminação de um céu, que passa a ser de quem chamou; a textura de origem pode ser liberada depois */
	async filter(equirectangular: THREE.Texture): Promise<THREE.WebGLRenderTarget> {
		await this.compile();
		const filtered = this.internals._allocateTargets();
		this.generator.fromEquirectangular(equirectangular, filtered);
		// só a memória do rascunho: ele volta sozinho no próximo céu
		this.internals._pingPongRenderTarget.dispose();
		return filtered;
	}

	/** Preenche o mapa da cena com a mistura de dois já filtrados (0 = só `from`) */
	blend(from: THREE.WebGLRenderTarget, to: THREE.WebGLRenderTarget, amount: number): void {
		const { uniforms } = this.mixer;
		uniforms.from.value = from.texture;
		uniforms.to.value = to.texture;
		uniforms.amount.value = amount;
		drawToTarget(this.renderer, this.target, this.mixer);
	}

	dispose(): void {
		this.generator.dispose();
		this.mixer.dispose();
		this.target.dispose();
	}
}
