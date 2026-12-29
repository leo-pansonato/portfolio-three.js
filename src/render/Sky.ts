import * as THREE from "three";

/** Limites do mapa de ganho, em stops (log2 da radiância), gravados por tools/assets/build_sky.mjs */
interface GainRange {
	minStops: number;
	maxStops: number;
}

/** Largura do equiretangular usado na iluminação: reflexos com 512 texels a cada 90° */
const ENVIRONMENT_WIDTH = 2048;

/** Radiância linear do céu na coordenada equiretangular `uv` */
const SKY_RADIANCE = /* glsl */ `
	uniform sampler2D baseMap;
	uniform sampler2D gainMap;
	uniform vec2 gainStops;

	float skyGain(vec2 uv) {
		return exp2(mix(gainStops.x, gainStops.y, textureLod(gainMap, uv, 0.0).r));
	}
`;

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

	/** Baixa e decodifica `<path>_base.webp`, `<path>_gain.webp` e `<path>.json` */
	static async load(path: string): Promise<Sky> {
		const images = new THREE.ImageBitmapLoader();
		images.setOptions({ imageOrientation: "flipY", colorSpaceConversion: "none", premultiplyAlpha: "none" });
		const [base, gain, range] = await Promise.all([
			images.loadAsync(`${path}_base.webp`),
			images.loadAsync(`${path}_gain.webp`),
			new THREE.FileLoader().setResponseType("json").loadAsync(`${path}.json`),
		]);

		const baseTexture = Sky.createTexture(base);
		baseTexture.colorSpace = THREE.SRGBColorSpace;
		baseTexture.minFilter = THREE.LinearMipmapLinearFilter;
		baseTexture.generateMipmaps = true;
		return new Sky(baseTexture, Sky.createTexture(gain), range as unknown as GainRange);
	}

	private static createTexture(image: ImageBitmap): THREE.Texture {
		const texture = new THREE.Texture(image);
		texture.flipY = false;
		texture.wrapS = THREE.RepeatWrapping;
		texture.minFilter = THREE.LinearFilter;
		texture.generateMipmaps = false;
		texture.needsUpdate = true;
		return texture;
	}

	/** Gera o mapa de iluminação da cena (PMREM); quem chama é dono do alvo devolvido */
	createEnvironment(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
		const target = new THREE.WebGLRenderTarget(ENVIRONMENT_WIDTH, ENVIRONMENT_WIDTH / 2, {
			type: THREE.HalfFloatType,
			depthBuffer: false,
		});
		target.texture.mapping = THREE.EquirectangularReflectionMapping;
		target.texture.wrapS = THREE.RepeatWrapping;
		const material = new THREE.ShaderMaterial({
			uniforms: this.mesh.material.uniforms,
			vertexShader: /* glsl */ `
				varying vec2 vUv;
				void main() {
					vUv = uv;
					gl_Position = vec4(position.xy, 0.0, 1.0);
				}
			`,
			// média de 2×2 na radiância já decodificada: preserva a energia do sol
			fragmentShader: /* glsl */ `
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
			`,
			depthTest: false,
			depthWrite: false,
			toneMapped: false,
		});
		const quad = new THREE.Mesh(this.mesh.geometry, material);
		quad.frustumCulled = false;

		const previousTarget = renderer.getRenderTarget();
		renderer.setRenderTarget(target);
		renderer.render(quad, new THREE.Camera());
		renderer.setRenderTarget(previousTarget);

		const generator = new THREE.PMREMGenerator(renderer);
		const environment = generator.fromEquirectangular(target.texture);
		generator.dispose();
		material.dispose();
		target.dispose();
		return environment;
	}

	/** Remove o fundo da cena e libera texturas, geometria e material */
	dispose(): void {
		this.mesh.removeFromParent();
		this.mesh.geometry.dispose();
		this.mesh.material.dispose();
		this.base.dispose();
		this.gain.dispose();
		// ImageBitmap guarda memória própria até ser fechado
		for (const { image } of [this.base, this.gain]) (image as Partial<ImageBitmap> | null)?.close?.();
	}
}
