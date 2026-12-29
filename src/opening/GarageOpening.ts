import CameraController from "../components/CameraController";
import Player from "../components/Player";
import { InputFrame, LookInput } from "../input/InputFrame";
import DawnTransition from "../render/DawnTransition";
import { ModelEntrance } from "../render/VehicleView";

/** Tempo para os discos de freio esquentarem na tomada da roda (s) */
const BRAKE_WARM_TIME = 3;
/** Comando a partir do qual o jogador assumiu o volante (0–1) */
const TAKEOVER_INPUT = 0.05;

interface Controls {
	readonly frame: Readonly<InputFrame>;
	readonly look: Readonly<LookInput>;
}

/**
 * Abertura do jogo: a câmera passeia pelos detalhes do carro, primeiro o de luz e depois o real, até o jogador
 * assumir o volante (direção, clique ou C). O cenário e o carro definitivos entram juntos num corte entre tomadas;
 * se o jogador já estiver dirigindo quando ficarem prontos, entram pelo amanhecer.
 */
export default class GarageOpening {
	/** Houve passeio; `playing` diz se ainda há */
	private started = false;
	private playing = false;
	private brakeHeat = 0;
	private showingBrakes = false;
	private entrance: Promise<ModelEntrance> | null = null;
	private resolveTakeover!: () => void;
	private readonly takeover = new Promise<void>((resolve) => (this.resolveTakeover = resolve));

	constructor(
		private readonly camera: CameraController,
		private readonly player: Player,
		private readonly controls: Controls,
		private readonly dawn: DawnTransition,
		private readonly setHint: (hint: string | null) => void,
	) {}

	/** Começa o passeio; sem isto (movimento reduzido), o cenário aparece direto */
	start(): void {
		this.started = this.playing = true;
		this.setHint("Acelere para assumir o volante");
		this.frameVehicle();
	}

	/** O veículo mudou: as tomadas dependem das medidas dele */
	frameVehicle(): void {
		if (!this.playing) return;
		this.camera.startInspection((shot) => {
			this.showingBrakes = shot === "roda";
			this.brakeHeat = 0;
		});
	}

	/**
	 * Troca a madrugada pelo cenário assim que der.
	 * @param worldReady o cenário pode ser desenhado
	 * @param carReady o modelo completo também (ou não virá)
	 */
	showWorld(worldReady: Promise<void>, carReady: Promise<void>): void {
		this.entrance = this.play(worldReady, carReady);
		void this.entrance.then(() => (this.entrance = null));
	}

	/** Espera o cenário e diz como o modelo do veículo deve aparecer; depois da abertura, sempre pela varredura */
	modelEntrance(): Promise<ModelEntrance> {
		return this.entrance ?? Promise.resolve("varredura");
	}

	update(deltaTime: number): void {
		if (!this.playing) return;
		if (this.showingBrakes) {
			this.brakeHeat = Math.min(1, this.brakeHeat + deltaTime / BRAKE_WARM_TIME);
			this.player.warmBrakes(this.brakeHeat);
		}
		const { throttle, brake, steer, handbrake } = this.controls.frame;
		const driving = throttle + brake + Math.abs(steer) > TAKEOVER_INPUT || handbrake;
		if (driving || this.controls.look.pointerLocked) this.camera.stopInspection();
		// também quando a tecla de câmera encerrou o passeio
		if (this.camera.isInspecting) return;
		this.playing = false;
		this.setHint(null);
		this.resolveTakeover();
	}

	private async play(worldReady: Promise<void>, carReady: Promise<void>): Promise<ModelEntrance> {
		await worldReady;
		if (!this.started) {
			this.dawn.drop();
			return "direta";
		}
		await Promise.race([carReady, this.takeover]);
		// trocar de veículo no meio do corte recomeça o passeio: tenta de novo
		while (this.playing && this.camera.isInspecting) {
			if (!(await this.camera.cutInspection())) continue;
			this.dawn.drop();
			return "direta";
		}
		await this.dawn.reveal();
		return "varredura";
	}
}
