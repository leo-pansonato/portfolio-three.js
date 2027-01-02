import * as THREE from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { createFullscreenMaterial } from "./imageTexture";

/** O sol e os mapas de sombra dele, como `LightingManager` os deixa a cada quadro */
export interface SunShadows {
	readonly sun: { readonly direction: THREE.Vector3; readonly color: THREE.Color; readonly intensity: number };
	readonly lights: readonly THREE.DirectionalLight[];
	/** Distância da câmera em que cada mapa acaba (m) */
	readonly splits: readonly number[];
}

interface ShaftsQuality {
	/** Paradas de cada raio pelo ar */
	readonly steps: number;
	/** Lado da imagem dos feixes sobre o da tela */
	readonly scale: number;
}

/** Até onde o ar conta (m), e a distância em que ele já conta 63% */
const REACH = 140;
const THICKNESS = 70;
/**
 * Quanto o ar mais escuro que a média em volta escurece a imagem (0–1), e quanto o mais claro soma, olhando para o sol.
 * Só o contraste conta: o céu e o horizonte fotografados já têm a luz do ar, e somá-la de novo lavaria a cena
 */
const DARKEN = 1.1;
const BRIGHTEN = 0.24;
/** Nível reduzido da imagem dos feixes que serve de média: cada ponto dele cobre cerca de 100 */
const AROUND = 6.6;
/** Lado do padrão que espalha as paradas entre pontos vizinhos; o borrão do mesmo lado o desfaz */
const PATTERN = 4;

const DISTANCE_GLSL = /* glsl */ `
	uniform vec2 clipRange; // plano de perto e de longe (m)

	float distanceOf(float depth) {
		return clipRange.x * clipRange.y / (clipRange.y - depth * (clipRange.y - clipRange.x));
	}
`;

/** Anda pelo ar até o que se vê em cada ponto e pergunta aos mapas de sombra se há sol ali */
const MARCH = /* glsl */ `
	precision highp sampler2DShadow;
	varying vec2 vUv;
	uniform sampler2D depthMap;
	uniform sampler2DShadow shadowMaps[CASCADES];
	uniform mat4 toShadow[CASCADES];
	uniform float splits[CASCADES];
	uniform mat4 toWorld; // da tela ao mundo
	uniform vec3 eye;
	uniform vec3 toSun;
	${DISTANCE_GLSL}

	float sunAt(vec3 place, float away) {
		float light = -1.0;
		#pragma unroll_loop_start
		for (int i = 0; i < 4; i++) {
			if (light < 0.0 && away < splits[ i ]) {
				vec3 spot = (toShadow[ i ] * vec4(place, 1.0)).xyz;
				light = texture(shadowMaps[ i ], spot);
			}
		}
		#pragma unroll_loop_end
		return abs(light);
	}

	void main() {
		float depth = textureLod(depthMap, vUv, 0.0).r;
		vec4 far = toWorld * vec4(2.0 * vUv - 1.0, 1.0, 1.0);
		vec3 ray = far.xyz / far.w - eye;
		float away = distanceOf(depth);
		// o raio inteiro vai até o plano de longe
		float along = length(ray) / clipRange.y;
		ray /= clipRange.y;
		float reach = min(away, ${REACH.toFixed(1)} / along);
		ivec2 cell = ivec2(gl_FragCoord.xy) & ${PATTERN - 1};
		// ordem de Bayer 4×4
		int a = cell.x ^ cell.y;
		int order = ((a & 1) << 3) | ((cell.y & 1) << 2) | (a & 2) | ((cell.y & 2) >> 1);
		float offset = (float(order) + 0.5) / 16.0;
		float lit = 0.0;
		float total = 0.0;
		for (int i = 0; i < STEPS; i++) {
			// mais paradas perto, onde as sombras são finas
			float t = (float(i) + offset) / float(STEPS);
			float at = reach * t * t;
			float weight = t * exp(-at * along / ${THICKNESS.toFixed(1)});
			lit += weight * sunAt(eye + ray * at, at);
			total += weight;
		}
		float air = 1.0 - exp(-reach * along / ${THICKNESS.toFixed(1)});
		lit /= total;
		float toward = dot(normalize(ray), toSun);
		// o ar espalha mais luz para a frente, na direção de quem olha para o sol
		float phase = 0.45 + 0.55 * pow(0.5 + 0.5 * toward, 4.0);
		gl_FragColor = vec4(air * lit, air, away, phase);
	}
`;

/** Junta os 4×4 vizinhos que estão à mesma distância: cada um parou noutros pontos do ar */
const SMOOTH = /* glsl */ `
	varying vec2 vUv;
	uniform sampler2D marchMap;

	void main() {
		ivec2 at = ivec2(gl_FragCoord.xy);
		ivec2 last = textureSize(marchMap, 0) - 1;
		vec4 own = texelFetch(marchMap, at, 0);
		float away = own.z;
		vec2 sum = vec2(0.0);
		float total = 0.0;
		for (int i = -1; i <= 2; i++) {
			for (int j = -1; j <= 2; j++) {
				vec3 near = texelFetch(marchMap, clamp(at + ivec2(i, j), ivec2(0), last), 0).xyz;
				float weight = 1.0 / (0.05 + abs(near.z - away) / min(near.z, away));
				sum += weight * near.xy;
				total += weight;
			}
		}
		gl_FragColor = vec4(sum / total, away, own.w);
	}
`;

/**
 * Para o passe de saída: `withShafts(cor, uv)`. A imagem dos feixes é pequena; cada ponto usa os vizinhos dela que estão
 * à mesma distância, para o contorno dos carros e troncos não vazar
 */
export const SHAFTS_GLSL = /* glsl */ `
	uniform sampler2D shaftsMap;
	uniform sampler2D shaftsDepth;
	const float SHAFTS_AROUND = ${AROUND.toFixed(1)};
	uniform vec3 shaftsSun; // cor do sol; zero = sem feixes
	${DISTANCE_GLSL}

	vec3 withShafts(vec3 color, vec2 uv) {
		if (shaftsSun == vec3(0.0)) return color;
		float away = distanceOf(textureLod(shaftsDepth, uv, 0.0).r);
		ivec2 size = textureSize(shaftsMap, 0);
		vec2 place = uv * vec2(size) - 0.5;
		ivec2 corner = ivec2(floor(place));
		vec2 part = fract(place);
		vec3 sum = vec3(0.0);
		float total = 0.0;
		for (int i = 0; i < 4; i++) {
			ivec2 step_ = ivec2(i & 1, i >> 1);
			vec4 near = texelFetch(shaftsMap, clamp(corner + step_, ivec2(0), size - 1), 0);
			vec2 share = mix(1.0 - part, part, vec2(step_));
			float weight = (share.x * share.y + 0.001) / (0.02 + abs(near.z - away) / min(near.z, away));
			sum += weight * near.xyw;
			total += weight;
		}
		sum /= total;
		vec2 around = textureLod(shaftsMap, uv, SHAFTS_AROUND).xy;
		float beam = sum.x - sum.y * around.x / max(around.y, 1e-4);
		return color * (1.0 + ${DARKEN.toFixed(3)} * min(beam, 0.0)) + shaftsSun * sum.z * max(beam, 0.0);
	}
`;

/** Uniformes que `SHAFTS_GLSL` lê */
export type ShaftsUniforms = Record<"shaftsMap" | "shaftsDepth" | "shaftsSun" | "clipRange", THREE.IUniform>;

/**
 * Feixes de luz: o sol no ar entre as árvores e na boca dos túneis, pelos mapas de sombra que já existem. Calcula uma
 * imagem pequena, que o passe de saída soma à cena. Dono dos alvos e materiais.
 */
export default class LightShaftsPass {
	readonly uniforms: ShaftsUniforms;
	private readonly march: THREE.WebGLRenderTarget;
	private readonly smooth: THREE.WebGLRenderTarget;
	private readonly marching: THREE.ShaderMaterial;
	private readonly smoothing: THREE.ShaderMaterial;
	private readonly quad = new FullScreenQuad();
	private readonly clipRange = { value: new THREE.Vector2() };
	private readonly sunColor = new THREE.Vector3();

	constructor(
		private readonly source: SunShadows,
		private readonly quality: ShaftsQuality,
		depth: THREE.Texture,
		private readonly camera: THREE.PerspectiveCamera,
	) {
		const options = {
			type: THREE.HalfFloatType,
			depthBuffer: false,
			minFilter: THREE.NearestFilter,
			magFilter: THREE.NearestFilter,
		} as const;
		this.march = new THREE.WebGLRenderTarget(1, 1, options);
		this.smooth = new THREE.WebGLRenderTarget(1, 1, {
			...options,
			generateMipmaps: true,
			minFilter: THREE.LinearMipmapLinearFilter,
			magFilter: THREE.LinearFilter,
		});
		this.smooth.texture.name = "LightShaftsPass.feixes";
		const { lights } = source;
		this.marching = createFullscreenMaterial(MARCH, {
			depthMap: { value: depth },
			shadowMaps: { value: lights.map(() => null) },
			toShadow: { value: lights.map(({ shadow }) => shadow.matrix) },
			splits: { value: [] },
			toWorld: { value: new THREE.Matrix4() },
			eye: { value: new THREE.Vector3() },
			toSun: { value: new THREE.Vector3() },
			clipRange: this.clipRange,
		});
		this.marching.defines = { STEPS: quality.steps, CASCADES: lights.length };
		this.smoothing = createFullscreenMaterial(SMOOTH, { marchMap: { value: this.march.texture } });
		this.uniforms = {
			shaftsMap: { value: this.smooth.texture },
			shaftsDepth: { value: depth },
			shaftsSun: { value: this.sunColor },
			clipRange: this.clipRange,
		};
	}

	/** Para compilar antes de usar, cada um com o alvo em que desenha */
	get materials(): readonly (readonly [THREE.ShaderMaterial, THREE.WebGLRenderTarget])[] {
		return [
			[this.marching, this.march],
			[this.smoothing, this.smooth],
		];
	}

	/** Há sol, e os mapas de sombra dele já existem; sem isso, nada a desenhar e ninguém precisa da profundidade */
	get active(): boolean {
		const { sun, lights } = this.source;
		return sun.intensity > 0 && this.camera.layers.isEnabled(0) && lights.every(({ shadow }) => shadow.map);
	}

	setSize(width: number, height: number): void {
		const { scale } = this.quality;
		for (const target of [this.march, this.smooth])
			target.setSize(Math.ceil(width * scale), Math.ceil(height * scale));
	}

	/** A saída deixa de somar os feixes */
	clear(): void {
		this.sunColor.setScalar(0);
	}

	/** Calcula os feixes da cena que acabou de ser desenhada; só chamar com `active` */
	render(renderer: THREE.WebGLRenderer): void {
		const { camera, marching, source, sunColor } = this;
		const { uniforms } = marching;
		const { sun, lights } = source;
		const maps = uniforms.shadowMaps.value as (THREE.Texture | null)[];
		for (let i = 0; i < lights.length; i++) maps[i] = lights[i].shadow.map!.depthTexture;
		uniforms.splits.value = source.splits;
		this.clipRange.value.set(camera.near, camera.far);
		(uniforms.toWorld.value as THREE.Matrix4).multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
		(uniforms.eye.value as THREE.Vector3).setFromMatrixPosition(camera.matrixWorld);
		(uniforms.toSun.value as THREE.Vector3).copy(sun.direction);
		sunColor.set(sun.color.r, sun.color.g, sun.color.b).multiplyScalar(BRIGHTEN * sun.intensity);
		this.fill(renderer, marching, this.march);
		this.fill(renderer, this.smoothing, this.smooth);
	}

	private fill(renderer: THREE.WebGLRenderer, material: THREE.Material, target: THREE.WebGLRenderTarget): void {
		this.quad.material = material;
		renderer.setRenderTarget(target);
		this.quad.render(renderer);
	}

	dispose(): void {
		for (const [material, target] of this.materials) {
			material.dispose();
			target.dispose();
		}
		this.quad.dispose();
	}
}
