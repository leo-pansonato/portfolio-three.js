import * as THREE from "three";
import EnvironmentFilter from "./EnvironmentFilter";
import { compileMaterials, uploadTextures } from "./gpuWarmup";
import { createFullscreenMaterial, disposeImageTexture, drawToTarget, loadImageTexture } from "./imageTexture";

/** Limites do mapa de ganho, em stops (log2 da radiância), gravados por tools/assets/build_sky.mjs */
interface GainRange {
	minStops: number;
	maxStops: number;
}

/** Largura do equiretangular usado na iluminação: reflexos com 512 texels a cada 90° */
export const ENVIRONMENT_WIDTH = 2048;

/** Largura do equiretangular desfocado para onde o piso distante se funde */
const HORIZON_WIDTH = 512;

/** Radiância linear do céu na coordenada equiretangular `uv` */
const SKY_RADIANCE = /* glsl */ `
	uniform sampler2D baseMap;
	uniform sampler2D gainMap;
	uniform vec2 gainStops;

	float skyGain(vec2 uv) {
		return exp2(mix(gainStops.x, gainStops.y, textureLod(gainMap, uv, 0.0).r));
	}
`;

/** Céu na resolução da iluminação: média de 2×2 na radiância já decodificada, que preserva a energia do sol */
const RADIANCE_SHADER = /* glsl */ `
	${SKY_RADIANCE}
	varying vec2 vUv;
	vec3 radiance(vec2 uv) {
		return textureLod(baseMap, uv, 0.0).rgb * skyGain(uv);
	}
	void main() {
		vec2 o = 0.5 / vec2(textureSize(baseMap, 0));
		gl_FragColor = vec4(0.25 * (
			radiance(vUv + o) + radiance(vUv - o) +
			radiance(vUv + vec2(o.x, -o.y)) + radiance(vUv + vec2(-o.x, o.y))
		), 1.0);
	}
`;

/** Céu desfocado do horizonte */
const HORIZON_SHADER = /* glsl */ `
	${SKY_RADIANCE}
	varying vec2 vUv;
	void main() {
		float lod = log2(float(textureSize(baseMap, 0).x) / ${HORIZON_WIDTH.toFixed(1)});
		gl_FragColor = vec4(textureLod(baseMap, vUv, lod).rgb * skyGain(vUv), 1.0);
	}
`;

/** Equiretangular linear em ponto flutuante */
function createDecodeTarget(width: number): THREE.WebGLRenderTarget {
	const target = new THREE.WebGLRenderTarget(width, Math.max(1, width / 2), {
		type: THREE.HalfFloatType,
		depthBuffer: false,
	});
	target.texture.mapping = THREE.EquirectangularReflectionMapping;
	target.texture.wrapS = THREE.RepeatWrapping;
	return target;
}

/**
 * Céu HDR equiretangular em duas imagens (base sRGB em resolução cheia + ganho log2 pequeno), decodificado na GPU.
 * O fundo é desenhado direto delas, depois dos opacos, sem cubemap em ponto flutuante; a iluminação
 * (`environment`, PMREM) sai de uma decodificação única em baixa resolução. Dono das texturas e do PMREM.
 */
export default class Sky {
	readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;

	private readonly radiance: THREE.ShaderMaterial;
	private readonly horizon: THREE.ShaderMaterial;
	private base: THREE.Texture | null = null;
	private gain: THREE.Texture | null = null;
	private disposed = false;

	/** Já com o shader definitivo, para ele compilar enquanto as imagens baixam (`load`) */
	constructor() {
		const material = new THREE.ShaderMaterial({
			name: "Sky",
			uniforms: {
				baseMap: { value: null as THREE.Texture | null },
				gainMap: { value: null as THREE.Texture | null },
				gainStops: { value: new THREE.Vector2() },
			},
			vertexShader: /* glsl */ `
				varying vec3 vDirection;
				void main() {
					vec4 view = inverse(projectionMatrix) * vec4(position.xy, 1.0, 1.0);
					vDirection = transpose(mat3(viewMatrix)) * (view.xyz / view.w);
					gl_Position = vec4(position.xy, 1.0, 1.0);
				}
			`,
			fragmentShader: /* glsl */ `
				#include <common>
				${SKY_RADIANCE}
				varying vec3 vDirection;
				void main() {
					vec2 uv = equirectUv(normalize(vDirection));
					vec2 dx = dFdx(uv);
					vec2 dy = dFdy(uv);
					// emenda em u = 0/1: a derivada salta uma volta inteira
					dx.x -= round(dx.x);
					dy.x -= round(dy.x);
					gl_FragColor = vec4(textureGrad(baseMap, uv, dx, dy).rgb * skyGain(uv), 1.0);
					#include <tonemapping_fragment>
					#include <colorspace_fragment>
				}
			`,
			depthWrite: false,
		});
		this.radiance = createFullscreenMaterial(RADIANCE_SHADER, material.uniforms);
		this.horizon = createFullscreenMaterial(HORIZON_SHADER, material.uniforms);
		this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
		this.mesh.name = "sky";
		this.mesh.frustumCulled = false;
		// último dos opacos: só preenche o que ficou descoberto
		this.mesh.renderOrder = 1000;
	}

	/** Baixa `<path>_base.webp`, `<path>_gain.webp` e `<path>.json` */
	async load(path: string): Promise<void> {
		const [base, gain, json] = await Promise.all([
			loadImageTexture(`${path}_base.webp`, { srgb: true, mipmaps: true }),
			loadImageTexture(`${path}_gain.webp`),
			new THREE.FileLoader().setResponseType("json").loadAsync(`${path}.json`),
		]);
		if (this.disposed) {
			disposeImageTexture(base);
			disposeImageTexture(gain);
			return;
		}
		const range = json as unknown as GainRange;
		const { uniforms } = this.mesh.material;
		this.base = uniforms.baseMap.value = base;
		this.gain = uniforms.gainMap.value = gain;
		uniforms.gainStops.value.set(range.minStops, range.maxStops);
	}

	/** Compila os shaders que decodificam o céu; não depende das imagens */
	async compile(renderer: THREE.WebGLRenderer): Promise<void> {
		const target = createDecodeTarget(1);
		await compileMaterials(renderer, [this.radiance, this.horizon], target);
		target.dispose();
	}

	/** Envia as imagens à GPU, sem travar; antes de `lightEnvironment` e `createHorizon` */
	upload(renderer: THREE.WebGLRenderer): Promise<void> {
		return uploadTextures(renderer, [this.base!, this.gain!]);
	}

	/** Preenche o mapa de iluminação da cena */
	async lightEnvironment(renderer: THREE.WebGLRenderer, filter: EnvironmentFilter): Promise<void> {
		const target = createDecodeTarget(ENVIRONMENT_WIDTH);
		drawToTarget(renderer, target, this.radiance);
		await filter.filter(target.texture);
		target.dispose();
	}

	/** Céu desfocado numa textura única e pequena; quem chama é dono do alvo devolvido */
	createHorizon(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
		const target = createDecodeTarget(HORIZON_WIDTH);
		drawToTarget(renderer, target, this.horizon);
		return target;
	}

	/** Remove o fundo da cena e libera texturas, geometria e material */
	dispose(): void {
		this.mesh.removeFromParent();
		this.mesh.geometry.dispose();
		for (const material of [this.mesh.material, this.radiance, this.horizon]) material.dispose();
		this.disposed = true;
		if (this.base) disposeImageTexture(this.base);
		if (this.gain) disposeImageTexture(this.gain);
	}
}
