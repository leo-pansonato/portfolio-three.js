import * as THREE from "three";

/** Tempo máximo de envio de texturas à GPU por fatia (ms) */
const UPLOAD_BUDGET = 4;

/**
 * Fila única de compilação. Um shader por vez: em lote, mesmo em paralelo, eles congelam o processo gráfico do
 * navegador por ~0,5 s e o cenário fica pronto depois (medido: 4,7 s contra 3,5 s).
 */
let queue: Promise<unknown> = Promise.resolve();

const yieldToFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * Compila os shaders de `materials` como serão desenhados em `target` (null = tela; faz parte da chave do shader).
 * Resolve quando podem ser usados sem travar a thread; não desenha nada.
 */
export async function compileMaterials(
	renderer: THREE.WebGLRenderer,
	materials: THREE.Material[],
	target: THREE.WebGLRenderTarget | null,
): Promise<void> {
	const geometry = new THREE.PlaneGeometry(2, 2);
	const camera = new THREE.Camera();
	await Promise.all(
		materials.map((material) => compileMesh(renderer, new THREE.Mesh(geometry, material), camera, target)),
	);
	geometry.dispose();
}

/** Compila cada malha de `object` (materiais repetidos uma vez só) com a iluminação de `scene` */
export async function compileObject(
	renderer: THREE.WebGLRenderer,
	object: THREE.Object3D,
	camera: THREE.Camera,
	target: THREE.WebGLRenderTarget | null,
	scene: THREE.Scene,
): Promise<void> {
	const seen = new Set<THREE.Material>();
	const jobs: Promise<unknown>[] = [];
	object.traverse((child) => {
		if (!(child instanceof THREE.Mesh)) return;
		const materials = [child.material].flat() as THREE.Material[];
		if (materials.every((material) => seen.has(material))) return;
		for (const material of materials) seen.add(material);
		jobs.push(compileMesh(renderer, child, camera, target, scene));
	});
	await Promise.all(jobs);
}

function compileMesh(
	renderer: THREE.WebGLRenderer,
	mesh: THREE.Mesh,
	camera: THREE.Camera,
	target: THREE.WebGLRenderTarget | null,
	scene: THREE.Scene | null = null,
): Promise<unknown> {
	const compilation = queue.then(() =>
		withTarget(renderer, target, () => renderer.compileAsync(mesh, camera, scene)),
	);
	queue = compilation.catch(() => {});
	return compilation;
}

/** Executa `action` com `target` como alvo corrente e restaura o anterior */
export function withTarget<T>(
	renderer: THREE.WebGLRenderer,
	target: THREE.WebGLRenderTarget | null,
	action: () => T,
): T {
	const previous = renderer.getRenderTarget();
	renderer.setRenderTarget(target);
	try {
		return action();
	} finally {
		renderer.setRenderTarget(previous);
	}
}

/** Envia texturas à GPU aos poucos, para não congelar o quadro */
export async function uploadTextures(renderer: THREE.WebGLRenderer, textures: Iterable<THREE.Texture>): Promise<void> {
	// com a fila da GPU cheia, o envio prenderia a thread até ela esvaziar
	await queue;
	let start = performance.now();
	for (const texture of textures) {
		renderer.initTexture(texture);
		if (performance.now() - start < UPLOAD_BUDGET) continue;
		await yieldToFrame();
		start = performance.now();
	}
}
