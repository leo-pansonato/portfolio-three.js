import * as THREE from "three";
import { SKIES, SkyId } from "../data/biomes/skies";
import EnvironmentFilter from "./EnvironmentFilter";
import { compileMaterials, uploadTextures } from "./gpuWarmup";
import { horizon, resetHorizon } from "./haze";
import { createFullscreenMaterial, disposeImageTexture, drawToTarget, loadImageTexture } from "./imageTexture";

/** Limites do mapa de ganho, em stops (log2 da radiância), gravados por tools/assets/build_sky.mjs */
interface GainRange {
	minStops: number;
	maxStops: number;
}

/** Um céu pronto para desenhar e iluminar */
interface SkyMaps {
	readonly base: THREE.Texture;
	readonly gain: THREE.Texture;
	readonly stops: THREE.Vector2;
	/** Mapa de iluminação; null sem renderer */
	readonly light: THREE.WebGLRenderTarget | null;
}

/** Largura do equiretangular usado na iluminação: reflexos com 512 texels a cada 90° */
const ENVIRONMENT_WIDTH = 2048;
/** Largura do equiretangular desfocado para onde o cenário distante se funde */
const HORIZON_WIDTH = 512;
/** Passos da mistura entre dois céus: a iluminação só é refeita quando ela anda um */
const BLEND_STEPS = 128;

/** Radiância linear de dois céus na coordenada equiretangular `uv`, um virando o outro */
const SKY_RADIANCE = /* glsl */ `
	uniform sampler2D baseMap;
	uniform sampler2D gainMap;
	uniform vec2 gainStops;
	uniform sampler2D nextBaseMap;
	uniform sampler2D nextGainMap;
	uniform vec2 nextGainStops;
	uniform float turned; // 0 = só o primeiro

	float skyGain(sampler2D map, vec2 stops, vec2 uv) {
		return exp2(mix(stops.x, stops.y, textureLod(map, uv, 0.0).r));
	}

	vec3 skyRadiance(vec2 uv, vec2 dx, vec2 dy) {
		vec3 sky = vec3(0.0);
		if (turned < 1.0) sky += (1.0 - turned) * textureGrad(baseMap, uv, dx, dy).rgb * skyGain(gainMap, gainStops, uv);
		if (turned > 0.0) sky += turned * textureGrad(nextBaseMap, uv, dx, dy).rgb * skyGain(nextGainMap, nextGainStops, uv);
		return sky;
	}
`;

/** Céu na resolução da iluminação: média de 2×2 na radiância já decodificada, que preserva a energia do sol */
const RADIANCE_SHADER = /* glsl */ `
	${SKY_RADIANCE}
	varying vec2 vUv;
	vec3 radiance(vec2 uv) {
		return skyRadiance(uv, vec2(0.0), vec2(0.0));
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
		gl_FragColor = vec4(skyRadiance(vUv, vec2(1.0 / ${HORIZON_WIDTH.toFixed(1)}, 0.0), vec2(0.0, 2.0 / ${HORIZON_WIDTH.toFixed(1)})), 1.0);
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

function createSkyUniforms() {
	return {
		baseMap: { value: null as THREE.Texture | null },
		gainMap: { value: null as THREE.Texture | null },
		gainStops: { value: new THREE.Vector2() },
		nextBaseMap: { value: null as THREE.Texture | null },
		nextGainMap: { value: null as THREE.Texture | null },
		nextGainStops: { value: new THREE.Vector2() },
		turned: { value: 0 },
	};
}

type DecodeMaps = Omit<SkyMaps, "light">;

function setMaps(uniforms: ReturnType<typeof createSkyUniforms>, from: DecodeMaps, to = from): void {
	uniforms.baseMap.value = from.base;
	uniforms.gainMap.value = from.gain;
	uniforms.gainStops.value.copy(from.stops);
	uniforms.nextBaseMap.value = to.base;
	uniforms.nextGainMap.value = to.gain;
	uniforms.nextGainStops.value.copy(to.stops);
}

/**
 * Céus HDR equiretangulares, cada um em duas imagens (base sRGB em resolução cheia + ganho log2 pequeno), decodificados
 * na GPU. O fundo é desenhado direto delas, depois dos opacos, sem cubemap em ponto flutuante; a iluminação
 * (`environment`, PMREM) sai de uma decodificação única em baixa resolução. Dois céus se misturam na imagem, na
 * iluminação e no horizonte ao mesmo tempo. Dono de tudo isso.
 */
export default class Sky {
	readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;

	private readonly uniforms = createSkyUniforms();
	/** À parte dos da imagem: um céu novo é decodificado enquanto outro está na tela */
	private readonly decodeUniforms = createSkyUniforms();
	private readonly radiance = createFullscreenMaterial(RADIANCE_SHADER, this.decodeUniforms);
	private readonly horizon = createFullscreenMaterial(HORIZON_SHADER, this.uniforms);
	private readonly filter: EnvironmentFilter | null;
	private readonly horizonTarget: THREE.WebGLRenderTarget | null;
	private readonly loading = new Map<SkyId, Promise<void>>();
	private readonly ready = new Map<SkyId, SkyMaps>();
	/** O que está na imagem: céus e passo da mistura */
	private shown: { from: SkyId; to: SkyId; step: number } | null = null;
	private disposed = false;

	/** Já com o shader definitivo, para ele compilar enquanto as imagens baixam (`load`); sem renderer, só baixa */
	constructor(private readonly renderer: THREE.WebGLRenderer | null) {
		this.filter = renderer && new EnvironmentFilter(renderer, ENVIRONMENT_WIDTH);
		this.horizonTarget = renderer && createDecodeTarget(HORIZON_WIDTH);
		const material = new THREE.ShaderMaterial({
			name: "Sky",
			uniforms: this.uniforms,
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
					gl_FragColor = vec4(skyRadiance(uv, dx, dy), 1.0);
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

	/** Mapa de iluminação da cena: o mesmo do começo ao fim, preenchido por `show` */
	get environment(): THREE.Texture | null {
		return this.filter?.target.texture ?? null;
	}

	/** Compila os shaders que decodificam e iluminam; não depende das imagens */
	async compile(): Promise<void> {
		if (!this.renderer) return;
		await Promise.all([
			compileMaterials(this.renderer, [this.radiance, this.horizon], this.horizonTarget),
			this.filter!.compile(),
		]);
	}

	/** Baixa um céu e o deixa pronto para `show`, sem travar; rejeita se faltar arquivo */
	load(id: SkyId): Promise<void> {
		let loading = this.loading.get(id);
		if (!loading) {
			loading = this.loadOnce(id);
			this.loading.set(id, loading);
			loading.catch(() => this.loading.delete(id));
		}
		return loading;
	}

	private async loadOnce(id: SkyId): Promise<void> {
		const { file, exposure } = SKIES[id];
		const path = `textures/sky/${file}`;
		const [base, gain, json] = await Promise.all([
			loadImageTexture(`${path}_base.webp`, { srgb: true, mipmaps: true }),
			loadImageTexture(`${path}_gain.webp`),
			new THREE.FileLoader().setResponseType("json").loadAsync(`${path}.json`),
		]);
		const { minStops, maxStops } = json as unknown as GainRange;
		const maps = { base, gain, stops: new THREE.Vector2(minStops + exposure, maxStops + exposure) };
		let light: THREE.WebGLRenderTarget | null = null;
		if (this.renderer && !this.disposed) {
			await Promise.all([uploadTextures(this.renderer, [base, gain]), this.compile()]);
			light = await this.lightOf(maps);
		}
		if (!this.disposed && this.loading.has(id)) this.ready.set(id, { ...maps, light });
		else disposeMaps({ ...maps, light });
	}

	private async lightOf(maps: DecodeMaps): Promise<THREE.WebGLRenderTarget> {
		const target = createDecodeTarget(ENVIRONMENT_WIDTH);
		setMaps(this.decodeUniforms, maps);
		drawToTarget(this.renderer!, target, this.radiance);
		const light = await this.filter!.filter(target.texture);
		target.dispose();
		return light;
	}

	/**
	 * Mostra um céu virando outro; chamar quando quiser, só faz algo se mudou. Um que ainda não chegou fica de fora.
	 * @param turned 0 = só `from`, 1 = só `to`
	 * @returns false se nenhum dos dois chegou
	 */
	show(from: SkyId, to: SkyId = from, turned = 0): boolean {
		const first = this.ready.has(from) ? from : to;
		const second = this.ready.has(to) ? to : first;
		const [a, b] = [this.ready.get(first), this.ready.get(second)];
		if (!a || !b) return false;
		const step = first === second ? 0 : Math.round(turned * BLEND_STEPS);
		const { shown, uniforms } = this;
		if (shown && shown.from === first && shown.to === second && shown.step === step) return true;
		this.shown = { from: first, to: second, step };
		setMaps(uniforms, a, b);
		uniforms.turned.value = step / BLEND_STEPS;
		if (!this.renderer) return true;
		drawToTarget(this.renderer, this.horizonTarget!, this.horizon);
		horizon.value = this.horizonTarget!.texture;
		this.filter!.blend(a.light!, b.light!, step / BLEND_STEPS);
		return true;
	}

	/** Libera os céus que não são destes; os que estão na imagem ficam */
	keep(ids: readonly SkyId[]): void {
		for (const id of [...this.loading.keys()]) {
			if (ids.includes(id) || id === this.shown?.from || id === this.shown?.to) continue;
			this.loading.delete(id);
			const maps = this.ready.get(id);
			this.ready.delete(id);
			if (maps) disposeMaps(maps);
		}
	}

	/** Remove o fundo da cena e libera texturas, geometria e materiais */
	dispose(): void {
		this.disposed = true;
		this.mesh.removeFromParent();
		this.mesh.geometry.dispose();
		for (const material of [this.mesh.material, this.radiance, this.horizon]) material.dispose();
		for (const maps of this.ready.values()) disposeMaps(maps);
		this.ready.clear();
		resetHorizon();
		this.filter?.dispose();
		this.horizonTarget?.dispose();
	}
}

function disposeMaps({ base, gain, light }: SkyMaps): void {
	disposeImageTexture(base);
	disposeImageTexture(gain);
	light?.dispose();
}
