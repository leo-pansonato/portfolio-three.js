import * as THREE from "three";
import { compileMaterials, uploadTextures, withTarget } from "./gpuWarmup";
import { disposeImageTexture, loadImageTexture, renderToTarget } from "./imageTexture";

/** Limites do mapa de ganho, em stops (log2 da radiância), gravados por tools/assets/build_sky.mjs */
interface GainRange {
	minStops: number;
	maxStops: number;
}

/** Largura do equiretangular usado na iluminação: reflexos com 512 texels a cada 90° */
const ENVIRONMENT_WIDTH = 2048;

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

/** Partes internas do PMREMGenerator que permitem compilar os shaders dele antes do uso (three 0.182) */
interface PmremInternals {
	_setSize(cubeSize: number): void;
	_allocateTargets(): THREE.WebGLRenderTarget;
	_equirectMaterial: THREE.Material;
	_ggxMaterial: THREE.Material;
}

/**
 * Céu HDR equiretangular em duas imagens (base sRGB em resolução cheia + ganho log2 pequeno), decodificado na GPU.
 * O fundo é desenhado direto delas, depois dos opacos, sem cubemap em ponto flutuante; a iluminação
 * (`environment`, PMREM) sai de uma decodificação única em baixa resolução. Dono das texturas e do PMREM.
 */
export default class Sky {
	readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;

	private constructor(
		private readonly base: THREE.Texture,
		private readonly gain: THREE.Texture,
		range: GainRange,
	) {
		const material = new THREE.ShaderMaterial({
			name: "Sky",
			uniforms: {
				baseMap: { value: base },
				gainMap: { value: gain },
				gainStops: { value: new THREE.Vector2(range.minStops, range.maxStops) },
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
		this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
		this.mesh.name = "sky";
		this.mesh.frustumCulled = false;
		// último dos opacos: só preenche o que ficou descoberto
		this.mesh.renderOrder = 1000;
	}

	/** Baixa `<path>_base.webp`, `<path>_gain.webp` e `<path>.json` */
	static async load(path: string): Promise<Sky> {
		const [base, gain, range] = await Promise.all([
			loadImageTexture(`${path}_base.webp`, { srgb: true, mipmaps: true }),
			loadImageTexture(`${path}_gain.webp`),
			new THREE.FileLoader().setResponseType("json").loadAsync(`${path}.json`),
		]);
		return new Sky(base, gain, range as unknown as GainRange);
	}

	/** Gera o mapa de iluminação da cena (PMREM); quem chama é dono do alvo devolvido */
	async createEnvironment(renderer: THREE.WebGLRenderer): Promise<THREE.WebGLRenderTarget> {
		// média de 2×2 na radiância já decodificada: preserva a energia do sol
		const decoding = this.decode(
			renderer,
			ENVIRONMENT_WIDTH,
			/* glsl */ `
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
		`,
		);

		const generator = new THREE.PMREMGenerator(renderer);
		const internals = generator as unknown as PmremInternals;
		internals._setSize(ENVIRONMENT_WIDTH / 4);
		const output = internals._allocateTargets();
		withTarget(renderer, output, () => generator.compileEquirectangularShader());
		await compileMaterials(renderer, [internals._equirectMaterial, internals._ggxMaterial], output);

		const target = await decoding;
		const environment = generator.fromEquirectangular(target.texture, output);
		generator.dispose();
		target.dispose();
		return environment;
	}

	/** Céu desfocado numa textura única e pequena; quem chama é dono do alvo devolvido */
	createHorizon(renderer: THREE.WebGLRenderer): Promise<THREE.WebGLRenderTarget> {
		return this.decode(
			renderer,
			HORIZON_WIDTH,
			/* glsl */ `
			void main() {
				float lod = log2(float(textureSize(baseMap, 0).x) / ${HORIZON_WIDTH.toFixed(1)});
				gl_FragColor = vec4(textureLod(baseMap, vUv, lod).rgb * skyGain(vUv), 1.0);
			}
		`,
		);
	}

	/** Decodifica o céu uma vez num equiretangular linear em ponto flutuante */
	private async decode(renderer: THREE.WebGLRenderer, width: number, main: string): Promise<THREE.WebGLRenderTarget> {
		const target = new THREE.WebGLRenderTarget(width, width / 2, { type: THREE.HalfFloatType, depthBuffer: false });
		target.texture.mapping = THREE.EquirectangularReflectionMapping;
		target.texture.wrapS = THREE.RepeatWrapping;
		await uploadTextures(renderer, [this.base, this.gain]);
		await renderToTarget(
			renderer,
			target,
			`${SKY_RADIANCE}\nvarying vec2 vUv;\n${main}`,
			this.mesh.material.uniforms,
		);
		return target;
	}

	/** Remove o fundo da cena e libera texturas, geometria e material */
	dispose(): void {
		this.mesh.removeFromParent();
		this.mesh.geometry.dispose();
		this.mesh.material.dispose();
		disposeImageTexture(this.base);
		disposeImageTexture(this.gain);
	}
}
