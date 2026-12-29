import * as THREE from "three";

/** Arquivos da abertura (céu, piso, carro de luz, carro e texturas dele): evita que o total comece pequeno e recue */
const EXPECTED_FILES = 20;
/** Peso dos arquivos e dos shaders no progresso; o que falta para 1 é a preparação final */
const FILES_SHARE = 0.55;
const SHADERS_SHARE = 0.37;
/** Taxa da suavização (1/s) */
const RATE = 3.5;

/**
 * Progresso real da abertura (0–1): arquivos concluídos no gerenciador padrão do three e shaders compilados,
 * suavizado para ser desenhado. Nunca recua.
 */
export default class LoadProgress {
	private target = 0;
	private smooth = 0;

	private files = 0;
	private completed = false;

	/** @param shaders fração dos shaders da abertura já compilados (0–1) */
	constructor(
		private readonly shaders: () => number,
		private readonly manager: THREE.LoadingManager = THREE.DefaultLoadingManager,
	) {
		manager.onProgress = (_url, loaded, total) => {
			this.files = Math.max(this.files, Math.min(loaded / Math.max(total, EXPECTED_FILES), 1));
		};
	}

	/** Valor suavizado, para desenhar */
	get value(): number {
		return this.smooth;
	}

	/** Tudo pronto: o valor segue até 1 e os próximos carregamentos (troca de veículo) não contam */
	complete(): void {
		this.completed = true;
		this.manager.onProgress = () => {};
	}

	update(deltaTime: number): void {
		const now = this.completed ? 1 : FILES_SHARE * this.files + SHADERS_SHARE * Math.min(this.shaders(), 1);
		this.target = Math.max(this.target, now);
		this.smooth += (this.target - this.smooth) * (1 - Math.exp(-RATE * deltaTime));
	}
}
