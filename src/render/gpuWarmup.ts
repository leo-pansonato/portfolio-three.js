import * as THREE from "three";
import { NIGHT_LAYER } from "./layers";

/** Tempo máximo de envio de texturas à GPU por fatia (ms) */
const UPLOAD_BUDGET = 4;
/** Uma imagem maior que isto (px) vai em faixas: uma de 2048 × 2048 de uma vez parava o quadro por até 25 ms */
const STRIP_PIXELS = 2048 * 256;

/**
 * Shaders compilando ao mesmo tempo. Medido na RTX 3050, sem cache: com 1 o carro fica pronto 2,5 s depois; com 6,
 * o processo gráfico do navegador congela por ~0,6 s.
 */
const MAX_COMPILING = 3;

/** Prioridade na fila: o que a próxima imagem precisa antes do que só será usado depois */
export enum Priority {
	BACKGROUND = -1,
	NORMAL = 0,
	/** A primeira imagem: ninguém espera nada antes dela */
	FIRST = 1,
}

interface Job {
	run: () => Promise<void>;
	priority: Priority;
	/** Roda sozinho: enviar textura com compilações em curso trava a thread até elas acabarem */
	exclusive: boolean;
}

const waiting: Job[] = [];
let active = 0;
let locked = false;

function schedule<T>(work: () => Promise<T>, priority: Priority, exclusive = false): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		waiting.push({ run: () => work().then(resolve, reject), priority, exclusive });
		startJobs();
	});
}

function startJobs(): void {
	while (waiting.length > 0 && !locked && active < MAX_COMPILING) {
		let next = 0;
		for (let i = 1; i < waiting.length; i++) if (waiting[i].priority > waiting[next].priority) next = i;
		const job = waiting[next];
		if (job.exclusive && active > 0) return;
		waiting.splice(next, 1);
		active++;
		locked = job.exclusive;
		void job.run().then(() => {
			active--;
			if (job.exclusive) locked = false;
			startJobs();
		});
	}
}

let requested = 0;
let finished = 0;
/** Compilações da abertura (madrugada, pós, iluminação, cenário e veículos): evita que o total comece pequeno */
const EXPECTED = 28;

/** Fração das compilações já concluídas (0–1), para o progresso da abertura */
export function compiledFraction(): number {
	return finished / Math.max(requested, EXPECTED);
}

const yieldToFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * Compila os shaders de `materials` como serão desenhados em `target` (null = tela; faz parte da chave do shader).
 * Resolve quando podem ser usados sem travar a thread; não desenha nada.
 */
export async function compileMaterials(
	renderer: THREE.WebGLRenderer,
	materials: THREE.Material[],
	target: THREE.WebGLRenderTarget | null,
	priority = Priority.NORMAL,
): Promise<void> {
	const geometry = new THREE.PlaneGeometry(2, 2);
	const camera = new THREE.Camera();
	await Promise.all(
		materials.map((material) =>
			compileMesh(renderer, new THREE.Mesh(geometry, material), camera, target, null, priority),
		),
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
	priority = Priority.NORMAL,
): Promise<void> {
	const seen = new Set<THREE.Material>();
	const jobs: Promise<unknown>[] = [];
	object.traverse((child) => {
		if (!(child instanceof THREE.Mesh) || child.layers.isEnabled(NIGHT_LAYER)) return;
		const materials = [child.material].flat() as THREE.Material[];
		if (materials.every((material) => seen.has(material))) return;
		for (const material of materials) seen.add(material);
		jobs.push(compileMesh(renderer, child, camera, target, scene, priority));
	});
	await Promise.all(jobs);
}

function compileMesh(
	renderer: THREE.WebGLRenderer,
	mesh: THREE.Mesh,
	camera: THREE.Camera,
	target: THREE.WebGLRenderTarget | null,
	scene: THREE.Scene | null = null,
	priority = Priority.NORMAL,
): Promise<unknown> {
	// `compile` percorre os filhos: sem eles, cada shader ocupa a própria vaga
	const alone = mesh.children.length > 0 ? mesh.clone(false) : mesh;
	requested++;
	return schedule(
		() => withTarget(renderer, target, () => renderer.compileAsync(alone, camera, scene)),
		priority,
	).finally(() => finished++);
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
export function uploadTextures(renderer: THREE.WebGLRenderer, textures: Iterable<THREE.Texture>): Promise<void> {
	return schedule(
		async () => {
			let start = performance.now();
			for (const texture of textures) {
				for (const _step of uploadSteps(renderer, texture)) {
					if (performance.now() - start < UPLOAD_BUDGET) continue;
					await yieldToFrame();
					start = performance.now();
				}
			}
		},
		Priority.NORMAL,
		true,
	);
}

/** Envia uma textura, com uma pausa possível depois de cada parte; só no fim ela está completa */
function* uploadSteps(renderer: THREE.WebGLRenderer, texture: THREE.Texture): Generator<void> {
	const { properties, state } = renderer;
	const { image, source } = texture;
	const isPlain = texture.format === THREE.RGBAFormat && texture.type === THREE.UnsignedByteType;
	const isBitmap = typeof ImageBitmap !== "undefined" && image instanceof ImageBitmap;
	// a mesma imagem pode já ter ido por outra textura
	if (!isPlain || !isBitmap || image.width * image.height <= STRIP_PIXELS || properties.has(source)) {
		renderer.initTexture(texture);
		yield;
		return;
	}
	// sem os dados, o Three.js só reserva a memória
	source.dataReady = false;
	renderer.initTexture(texture);
	source.dataReady = true;
	// `copyTextureToTexture` faria o mesmo, mas consulta o estado da placa de vídeo e espera por ela a cada faixa
	const gl = renderer.getContext() as WebGL2RenderingContext;
	const { width, height } = image;
	const rows = Math.max(1, Math.floor(STRIP_PIXELS / width));
	for (let y = 0; y < height; y += rows) {
		// descartada durante a pausa
		if (!properties.has(texture)) return;
		const { __webglTexture } = properties.get(texture) as { __webglTexture: WebGLTexture };
		state.bindTexture(gl.TEXTURE_2D, __webglTexture);
		gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, texture.flipY);
		gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, texture.premultiplyAlpha);
		gl.pixelStorei(gl.UNPACK_ROW_LENGTH, width);
		gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y);
		const count = Math.min(rows, height - y);
		gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y, width, count, gl.RGBA, gl.UNSIGNED_BYTE, image);
		gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
		gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
		if (y + rows >= height && texture.generateMipmaps) gl.generateMipmap(gl.TEXTURE_2D);
		state.unbindTexture();
		yield;
	}
}
