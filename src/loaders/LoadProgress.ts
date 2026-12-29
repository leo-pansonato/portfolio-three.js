import * as THREE from "three";

/** Arquivos da abertura (céu, piso, carro de luz, carro e texturas dele): evita que o total comece pequeno e recue */
const EXPECTED_FILES = 20;
/** Fração do progresso que depende dos arquivos; o resto é a preparação da GPU */
const FILES_SHARE = 0.8;
/** Taxa da suavização (1/s) */
const RATE = 3.5;

/**
 * Progresso real da abertura (0–1): arquivos concluídos no gerenciador padrão do three mais o fim da preparação,
 * suavizado para ser desenhado. Nunca recua.
 */
export default class LoadProgress {
	private target = 0;
	private smooth = 0;

	constructor(private readonly manager: THREE.LoadingManager = THREE.DefaultLoadingManager) {
		manager.onProgress = (_url, loaded, total) => {
			const files = Math.min(loaded / Math.max(total, EXPECTED_FILES), 1);
			this.target = Math.max(this.target, FILES_SHARE * files);
		};
	}

	/** Valor suavizado, para desenhar */
	get value(): number {
		return this.smooth;
	}

	/** Tudo pronto: o valor segue até 1 e os próximos carregamentos (troca de veículo) não contam */
	complete(): void {
		this.target = 1;
		this.manager.onProgress = () => {};
	}

	update(deltaTime: number): void {
		this.smooth += (this.target - this.smooth) * (1 - Math.exp(-RATE * deltaTime));
	}
}
