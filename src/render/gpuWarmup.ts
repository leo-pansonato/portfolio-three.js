import * as THREE from "three";
import { NIGHT_LAYER } from "./layers";

/** Tempo máximo de envio de texturas à GPU por fatia (ms) */
const UPLOAD_BUDGET = 4;

/**
 * Shaders compilando ao mesmo tempo. Medido na RTX 3050, sem cache: com 1 o carro fica pronto 2,5 s depois; com 6,
 * o processo gráfico do navegador congela por ~0,6 s.
 */
const MAX_COMPILING = 3;

/** Vagas de compilação: cada uma é o fim do último shader que entrou nela */
const slots: Promise<unknown>[] = Array.from({ length: MAX_COMPILING }, () => Promise.resolve());
let nextSlot = 0;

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

/**
 * Compila cada malha de `object` (materiais repetidos uma vez só) com a iluminação de `scene`. As da madrugada ficam
 * de fora: já têm shader, e recompilá-lo com as luzes do cenário trocaria o que está em uso.
 */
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
		if (!(child instanceof THREE.Mesh) || child.layers.isEnabled(NIGHT_LAYER)) return;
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
	// `compile` percorre os filhos: sem eles, cada shader ocupa a própria vaga
	const alone = mesh.children.length > 0 ? mesh.clone(false) : mesh;
	const slot = nextSlot++ % slots.length;
	const compilation = slots[slot].then(() =>
		withTarget(renderer, target, () => renderer.compileAsync(alone, camera, scene)),
	);
	slots[slot] = compilation.catch(() => {});
	return compilation;
}

/** Resolve com a fila de compilação vazia: enviar textura ou descartar shader antes disso trava à espera dela */
export async function compilationIdle(): Promise<void> {
	await Promise.all(slots);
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
	await compilationIdle();
	let start = performance.now();
	for (const texture of textures) {
		renderer.initTexture(texture);
		if (performance.now() - start < UPLOAD_BUDGET) continue;
		await yieldToFrame();
		start = performance.now();
	}
}
