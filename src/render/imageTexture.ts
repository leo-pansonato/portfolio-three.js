import * as THREE from "three";
import { withTarget } from "./gpuWarmup";

export interface ImageTextureOptions {
	/** Cor em sRGB (padrão: dados lineares) */
	srgb?: boolean;
	mipmaps?: boolean;
	wrapT?: THREE.Wrapping;
	anisotropy?: number;
	/** Lado máximo (px): uma imagem maior é reduzida ao decodificar */
	maxSize?: number;
}

/** Baixa uma imagem decodificada fora da thread principal; repete na horizontal. Liberar com `disposeImageTexture`. */
export async function loadImageTexture(url: string, options: ImageTextureOptions = {}): Promise<THREE.Texture> {
	const loader = new THREE.ImageBitmapLoader();
	loader.setOptions({ imageOrientation: "flipY", colorSpaceConversion: "none", premultiplyAlpha: "none" });
	const image = await shrinkImage(await loader.loadAsync(url), options.maxSize ?? Infinity);
	const texture = new THREE.Texture(image);
	texture.flipY = false;
	texture.wrapS = THREE.RepeatWrapping;
	texture.wrapT = options.wrapT ?? THREE.ClampToEdgeWrapping;
	texture.colorSpace = options.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
	texture.generateMipmaps = options.mipmaps ?? false;
	texture.minFilter = options.mipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
	texture.anisotropy = options.anisotropy ?? 1;
	texture.needsUpdate = true;
	return texture;
}

/** A imagem com no máximo `maxSize` px de lado; se precisar reduzir, libera a original */
export async function shrinkImage(image: ImageBitmap, maxSize: number): Promise<ImageBitmap> {
	const shrink = maxSize / Math.max(image.width, image.height);
	if (shrink >= 1) return image;
	const small = await createImageBitmap(image, {
		resizeWidth: Math.round(image.width * shrink),
		resizeHeight: Math.round(image.height * shrink),
		resizeQuality: "high",
		colorSpaceConversion: "none",
		premultiplyAlpha: "none",
	});
	image.close();
	return small;
}

/** Profundidade de uma imagem vazia: nada na frente. Compartilhada, nunca liberada */
export const NO_DEPTH = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
NO_DEPTH.needsUpdate = true;

/** Libera a textura na GPU e a memória própria do ImageBitmap */
export function disposeImageTexture(texture: THREE.Texture): void {
	texture.dispose();
	(texture.image as Partial<ImageBitmap> | null)?.close?.();
}

/** Material de tela cheia (`varying vec2 vUv`) para `drawToTarget` */
export function createFullscreenMaterial(
	fragmentShader: string,
	uniforms: Record<string, THREE.IUniform> = {},
): THREE.ShaderMaterial {
	return new THREE.ShaderMaterial({
		uniforms,
		vertexShader: /* glsl */ `
			varying vec2 vUv;
			void main() {
				vUv = uv;
				gl_Position = vec4(position.xy, 0.0, 1.0);
			}
		`,
		fragmentShader,
		depthTest: false,
		depthWrite: false,
		toneMapped: false,
	});
}

/** Desenha um material de `createFullscreenMaterial` num alvo; trava se o shader dele ainda não compilou */
export function drawToTarget(
	renderer: THREE.WebGLRenderer,
	target: THREE.WebGLRenderTarget,
	material: THREE.ShaderMaterial,
): void {
	const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
	quad.frustumCulled = false;
	withTarget(renderer, target, () => renderer.render(quad, new THREE.Camera()));
	quad.geometry.dispose();
}
