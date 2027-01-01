import * as THREE from "three";
import { createFullscreenMaterial, disposeImageTexture, drawToTarget, loadImageTexture } from "./imageTexture";
import { compileMaterials, uploadTextures } from "./gpuWarmup";

const MACRO_SIZE = 512;

/** Ruídos de baixa frequência, um por canal, que se repetem nas bordas: idade, manchas, remendos, granulação */
const MACRO_SHADER = /* glsl */ `
	varying vec2 vUv;

	/** Hash sem seno (Hoskins): mesmo resultado em qualquer GPU */
	vec2 hash22(vec2 p) {
		vec3 q = fract(p.xyx * vec3(0.1031, 0.1030, 0.0973));
		q += dot(q, q.yzx + 33.33);
		return fract((q.xx + q.yz) * q.zy);
	}

	float noise(vec2 uv, float cells, float seed) {
		vec2 p = uv * cells;
		vec2 cell = floor(p);
		vec2 f = p - cell;
		vec2 w = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
		float corners[4];
		for (int i = 0; i < 4; i++) {
			vec2 o = vec2(i & 1, i >> 1);
			corners[i] = dot(hash22(mod(cell + o, cells) + seed) * 2.0 - 1.0, f - o);
		}
		return mix(mix(corners[0], corners[1], w.x), mix(corners[2], corners[3], w.x), w.y);
	}

	float fbm(vec2 uv, float cells, float seed) {
		float sum = 0.0;
		float amplitude = 0.9;
		for (int i = 0; i < 6; i++) {
			sum += amplitude * noise(uv, cells, seed + float(i) * 19.0);
			cells *= 2.0;
			amplitude *= 0.55;
		}
		return clamp(0.5 + 0.62 * sum, 0.0, 1.0);
	}

	void main() {
		gl_FragColor = vec4(fbm(vUv, 4.0, 3.0), fbm(vUv, 9.0, 131.0), fbm(vUv, 3.0, 257.0), fbm(vUv, 32.0, 389.0));
	}
`;

/** Nitidez das texturas: lado máximo (px) e amostras do filtro anisotrópico */
export interface TextureDetail {
	readonly maxSize: number;
	readonly anisotropy: number;
}

/** Cor e superfície (normal rg, rugosidade b) de um piso fotografado */
export interface AsphaltSet {
	color: THREE.Texture;
	surface: THREE.Texture;
}

/** Baixa um piso compilado por `tools/assets/build_ground.mjs`; liberar com `disposeAsphalt` */
export async function loadAsphalt(
	path: string,
	renderer: THREE.WebGLRenderer,
	{ maxSize, anisotropy }: TextureDetail,
): Promise<AsphaltSet> {
	const options = {
		mipmaps: true,
		wrapT: THREE.RepeatWrapping,
		anisotropy: Math.min(anisotropy, renderer.capabilities.getMaxAnisotropy()),
		maxSize,
	};
	const [color, surface] = await Promise.all([
		loadImageTexture(`${path}_color.webp`, { ...options, srgb: true }),
		loadImageTexture(`${path}_surface.webp`, options),
	]);
	return { color, surface };
}

export function disposeAsphalt({ color, surface }: AsphaltSet): void {
	disposeImageTexture(color);
	disposeImageTexture(surface);
}

/**
 * Texturas do piso: asfaltos fotografados (compilados por tools/assets/build_ground.mjs)
 * e um ruído de grande escala, gerado uma vez na GPU, que esconde a repetição deles. Dono de todas.
 */
export default class GroundTextures {
	private constructor(
		readonly road: AsphaltSet,
		readonly yard: AsphaltSet,
		readonly macro: THREE.WebGLRenderTarget,
	) {}

	static async load(path: string, renderer: THREE.WebGLRenderer, detail: TextureDetail): Promise<GroundTextures> {
		const [road, yard, macro] = await Promise.all([
			loadAsphalt(`${path}/asphalt_track`, renderer, detail),
			loadAsphalt(`${path}/clean_asphalt`, renderer, detail),
			GroundTextures.createMacro(renderer),
		]);
		await uploadTextures(renderer, [road.color, road.surface, yard.color, yard.surface]);
		return new GroundTextures(road, yard, macro);
	}

	private static async createMacro(renderer: THREE.WebGLRenderer): Promise<THREE.WebGLRenderTarget> {
		const macro = new THREE.WebGLRenderTarget(MACRO_SIZE, MACRO_SIZE, {
			wrapS: THREE.RepeatWrapping,
			wrapT: THREE.RepeatWrapping,
			minFilter: THREE.LinearMipmapLinearFilter,
			generateMipmaps: true,
			depthBuffer: false,
		});
		const material = createFullscreenMaterial(MACRO_SHADER);
		await compileMaterials(renderer, [material], macro);
		drawToTarget(renderer, macro, material);
		material.dispose();
		return macro;
	}

	dispose(): void {
		disposeAsphalt(this.road);
		disposeAsphalt(this.yard);
		this.macro.dispose();
	}
}
