import * as THREE from "three";
import { compileObject, Priority, uploadTextures } from "./gpuWarmup";

/**
 * Deixa objetos prontos para desenhar antes de aparecerem: compila os shaders em paralelo
 * e envia as texturas aos poucos, para a abertura e a troca de veículo não congelarem o quadro.
 */
export default class ModelWarmup {
	/** Na camada do cenário: a câmera do jogo pode estar na da madrugada, e sem ver as luzes o shader seria outro */
	private readonly camera = new THREE.PerspectiveCamera();

	/**
	 * @param ready iluminação definitiva da cena: ela muda os shaders, e compilar antes seria trabalho perdido
	 * @param setupMaterials configura os materiais como a cena fará (sombras), senão o shader compilado seria outro
	 * @param target alvo em que a cena é desenhada (null = tela); também faz parte da chave do shader
	 */
	constructor(
		private readonly renderer: THREE.WebGLRenderer,
		private readonly scene: THREE.Scene,
		private readonly ready: Promise<unknown>,
		private readonly setupMaterials: (object: THREE.Object3D) => void,
		private readonly target: () => THREE.WebGLRenderTarget | null,
	) {}

	/** Só compila, sem esperar a iluminação: para objetos cuja forma final já é conhecida */
	async compile(objects: THREE.Object3D[], priority = Priority.NORMAL): Promise<void> {
		for (const object of objects) this.setupMaterials(object);
		await Promise.all(
			objects.map((object) =>
				compileObject(this.renderer, object, this.camera, this.target(), this.scene, priority),
			),
		);
	}

	async prepare(objects: THREE.Object3D[]): Promise<void> {
		await this.ready;
		const compiling = this.compile(objects);
		const textures = new Set<THREE.Texture>();
		for (const object of objects) {
			object.traverse((child) => {
				if (!(child instanceof THREE.Mesh)) return;
				for (const material of [child.material].flat() as THREE.Material[]) {
					for (const value of Object.values(material))
						if (value instanceof THREE.Texture) textures.add(value);
				}
			});
		}
		await uploadTextures(this.renderer, textures);
		await compiling;
	}
}
