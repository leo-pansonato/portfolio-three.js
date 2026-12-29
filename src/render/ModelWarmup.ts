import * as THREE from "three";

/** Tempo máximo de envio de texturas à GPU por quadro (ms) */
const UPLOAD_BUDGET = 4;

const nextFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * Deixa um modelo pronto para desenhar antes de ele entrar na cena: compila os shaders em paralelo
 * e envia as texturas aos poucos, para a troca de veículo não congelar o quadro.
 */
export default class ModelWarmup {
	/**
	 * @param ready iluminação definitiva da cena: ela muda os shaders, e compilar antes seria trabalho perdido
	 * @param setupMaterials configura os materiais como a cena fará (sombras), senão o shader compilado seria outro
	 * @param target alvo em que a cena é desenhada (null = tela); também faz parte da chave do shader
	 */
	constructor(
		private readonly renderer: THREE.WebGLRenderer,
		private readonly scene: THREE.Scene,
		private readonly camera: THREE.Camera,
		private readonly ready: Promise<unknown>,
		private readonly setupMaterials: (object: THREE.Object3D) => void,
		private readonly target: () => THREE.WebGLRenderTarget | null,
	) {}

	async prepare(objects: THREE.Object3D[]): Promise<void> {
		await this.ready;
		const textures = new Set<THREE.Texture>();
		const compiling: Promise<unknown>[] = [];
		const previousTarget = this.renderer.getRenderTarget();
		this.renderer.setRenderTarget(this.target());
		for (const object of objects) {
			this.setupMaterials(object);
			compiling.push(this.renderer.compileAsync(object, this.camera, this.scene));
			object.traverse((child) => {
				if (!(child instanceof THREE.Mesh)) return;
				for (const material of [child.material].flat() as THREE.Material[]) {
					for (const value of Object.values(material))
						if (value instanceof THREE.Texture) textures.add(value);
				}
			});
		}
		this.renderer.setRenderTarget(previousTarget);

		let start = performance.now();
		for (const texture of textures) {
			this.renderer.initTexture(texture);
			if (performance.now() - start < UPLOAD_BUDGET) continue;
			await nextFrame();
			start = performance.now();
		}
		await Promise.all(compiling);
	}
}
