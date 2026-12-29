import * as THREE from "three";
import { compileMaterials } from "./gpuWarmup";

export interface ImageTextureOptions {
	/** Cor em sRGB (padrão: dados lineares) */
	srgb?: boolean;
	mipmaps?: boolean;
	wrapT?: THREE.Wrapping;
	anisotropy?: number;
}

/** Baixa uma imagem decodificada fora da thread principal; repete na horizontal. Liberar com `disposeImageTexture`. */
export async function loadImageTexture(url: string, options: ImageTextureOptions = {}): Promise<THREE.Texture> {
	const loader = new THREE.ImageBitmapLoader();
	loader.setOptions({ imageOrientation: "flipY", colorSpaceConversion: "none", premultiplyAlpha: "none" });
	const texture = new THREE.Texture(await loader.loadAsync(url));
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

/** Libera a textura na GPU e a memória própria do ImageBitmap */
export function disposeImageTexture(texture: THREE.Texture): void {
	texture.dispose();
	(texture.image as Partial<ImageBitmap> | null)?.close?.();
}

/** Desenha um fragment shader de tela cheia (`varying vec2 vUv`) uma vez num alvo, sem travar enquanto ele compila */
export async function renderToTarget(
	renderer: THREE.WebGLRenderer,
	target: THREE.WebGLRenderTarget,
	fragmentShader: string,
	uniforms: Record<string, THREE.IUniform> = {},
): Promise<void> {
	const material = new THREE.ShaderMaterial({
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
	await compileMaterials(renderer, [material], target);
	const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
	quad.frustumCulled = false;
	const previousTarget = renderer.getRenderTarget();
	renderer.setRenderTarget(target);
	renderer.render(quad, new THREE.Camera());
	renderer.setRenderTarget(previousTarget);
	quad.geometry.dispose();
	material.dispose();
}
