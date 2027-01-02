import * as THREE from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { acceptLightHalos } from "./lightHalo";

const HORIZONTAL = new THREE.Vector2(1, 0);
const VERTICAL = new THREE.Vector2(0, 1);

/** A mesma gaussiana com metade das leituras: entre dois vizinhos, o filtro da placa já faz a média pesada */
const PAIRED_BLUR = /* glsl */ `
	varying vec2 vUv;
	uniform sampler2D colorTexture;
	uniform vec2 invSize;
	uniform vec2 direction;
	uniform float gaussianCoefficients[KERNEL_RADIUS];

	void main() {
		vec3 sum = gaussianCoefficients[0] * texture2D(colorTexture, vUv).rgb;
		for (int i = 1; i < KERNEL_RADIUS; i += 2) {
			float near = gaussianCoefficients[i];
			float far = i + 1 < KERNEL_RADIUS ? gaussianCoefficients[i + 1] : 0.0;
			float weight = near + far;
			vec2 away = direction * invSize * (float(i) + far / weight);
			sum += weight * (texture2D(colorTexture, vUv + away).rgb + texture2D(colorTexture, vUv - away).rgb);
		}
		gl_FragColor = vec4(sum, 1.0);
	}
`;

/**
 * Bloom do Three.js que só calcula o halo e o deixa em `halo`, para o passe de saída somar. O original soma de volta no
 * alvo da cena, com todas as amostras do MSAA, que precisam ser juntadas outra vez.
 */
export default class BloomPass extends UnrealBloomPass {
	private readonly quad = new FullScreenQuad();

	constructor(size: THREE.Vector2, strength: number, radius: number, threshold: number) {
		super(size, strength, radius, threshold);
		acceptLightHalos(this);
		for (const material of this.separableBlurMaterials) material.fragmentShader = PAIRED_BLUR;
		const { uniforms } = this.compositeMaterial;
		uniforms.bloomStrength.value = strength;
		uniforms.bloomRadius.value = radius;
		// cada passe cobre o alvo inteiro: nem limpar nem profundidade
		for (const material of [this.materialHighPassFilter, ...this.separableBlurMaterials, this.compositeMaterial])
			material.depthTest = material.depthWrite = false;
		for (const target of [this.renderTargetBright, ...this.renderTargetsHorizontal, ...this.renderTargetsVertical])
			target.depthBuffer = false;
	}

	/** Metade da resolução da imagem; linear, a somar antes do tone mapping */
	get halo(): THREE.Texture {
		return this.renderTargetsHorizontal[0].texture;
	}

	override render(
		renderer: THREE.WebGLRenderer,
		_writeBuffer: THREE.WebGLRenderTarget,
		readBuffer: THREE.WebGLRenderTarget,
	): void {
		const draw = (material: THREE.Material, target: THREE.WebGLRenderTarget) => {
			this.quad.material = material;
			renderer.setRenderTarget(target);
			// o desenho cobre tudo: sem isto, a placa do celular busca na memória a imagem anterior
			renderer.clearColor();
			this.quad.render(renderer);
		};
		const { autoClear } = renderer;
		renderer.autoClear = false;

		this.materialHighPassFilter.uniforms.tDiffuse.value = readBuffer.texture;
		draw(this.materialHighPassFilter, this.renderTargetBright);

		let source = this.renderTargetBright;
		this.separableBlurMaterials.forEach((material, i) => {
			const { uniforms } = material;
			uniforms.colorTexture.value = source.texture;
			uniforms.direction.value = HORIZONTAL;
			draw(material, this.renderTargetsHorizontal[i]);
			uniforms.colorTexture.value = this.renderTargetsHorizontal[i].texture;
			uniforms.direction.value = VERTICAL;
			draw(material, this.renderTargetsVertical[i]);
			source = this.renderTargetsVertical[i];
		});

		draw(this.compositeMaterial, this.renderTargetsHorizontal[0]);
		renderer.autoClear = autoClear;
	}
}
