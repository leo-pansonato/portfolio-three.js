import * as THREE from "three";
import { compileMaterials, withTarget } from "./gpuWarmup";

/** Partes internas do PMREMGenerator que permitem compilar os shaders dele antes do uso (three 0.182) */
interface PmremInternals {
	_setSize(cubeSize: number): void;
	_allocateTargets(): THREE.WebGLRenderTarget;
	_equirectMaterial: THREE.Material;
	_ggxMaterial: THREE.Material;
}

/**
 * Filtra um céu equiretangular no mapa de iluminação da cena (PMREM). O alvo existe desde o começo, ainda vazio:
 * ele faz parte da chave dos shaders iluminados, que assim podem compilar enquanto o céu baixa.
 */
export default class EnvironmentFilter {
	readonly target: THREE.WebGLRenderTarget;
	private readonly generator: THREE.PMREMGenerator;
	private compiled: Promise<void> | null = null;

	/** @param width largura do equiretangular que será filtrado (px) */
	constructor(
		private readonly renderer: THREE.WebGLRenderer,
		width: number,
	) {
		this.generator = new THREE.PMREMGenerator(renderer);
		const internals = this.generator as unknown as PmremInternals;
		internals._setSize(width / 4);
		this.target = internals._allocateTargets();
	}

	/** Compila os shaders do filtro; `filter` faz isso se ninguém fez antes */
	compile(): Promise<void> {
		return (this.compiled ??= this.compileOnce());
	}

	private compileOnce(): Promise<void> {
		const { renderer, target } = this;
		withTarget(renderer, target, () => this.generator.compileEquirectangularShader());
		const { _equirectMaterial, _ggxMaterial } = this.generator as unknown as PmremInternals;
		return compileMaterials(renderer, [_equirectMaterial, _ggxMaterial], target);
	}

	/** Preenche `target` a partir do céu; a textura de origem pode ser liberada depois */
	async filter(equirectangular: THREE.Texture): Promise<void> {
		await this.compile();
		this.generator.fromEquirectangular(equirectangular, this.target);
		this.generator.dispose();
	}

	dispose(): void {
		this.generator.dispose();
		this.target.dispose();
	}
}
