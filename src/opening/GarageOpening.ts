import CameraController from "../components/CameraController";
import Player from "../components/Player";
import { InputFrame, LookInput } from "../input/InputFrame";
import * as THREE from "three";
import DawnTransition from "../render/DawnTransition";
import { ModelEntrance } from "../render/VehicleView";

/** Na tomada da roda, os discos esquentam até esta temperatura (°C), neste tempo (s) */
const BRAKE_SHOW_TEMPERATURE = 800;
const BRAKE_WARM_TIME = 2;
/** Na tomada da lanterna, a luz de freio espera e acende nestes tempos (s) */
const BRAKE_LIGHT_DELAY = 1.2;
const BRAKE_LIGHT_RISE = 0.35;
/** Tomadas que mostram a traseira do carro */
const REAR_SHOTS: readonly (string | null)[] = ["lanterna", "traseira"];
/** Comando a partir do qual o jogador assumiu o volante (0–1) */
const TAKEOVER_INPUT = 0.05;

interface Controls {
	readonly frame: Readonly<InputFrame>;
	readonly look: Readonly<LookInput>;
}

/**
 * Abertura do jogo: a câmera passeia pelos detalhes do carro, primeiro o de luz e depois o real, até o jogador
 * assumir o volante (direção, clique ou C). O amanhecer revela o cenário e uma varredura lenta, o carro, dentro da
 * tomada em cena; se o jogador já estiver dirigindo quando o cenário ficar pronto, ele entra sem esperar o carro.
 */
export default class GarageOpening {
	/** Houve passeio; `playing` diz se ainda há */
	private started = false;
	private playing = false;
	/** Quanto os discos já esquentaram na tomada da roda (0–1) */
	private brakeHeat = 0;
	private shot: string | null = null;
	private shotTime = 0;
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
			this.shot = shot;
			this.shotTime = 0;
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
		this.shotTime += deltaTime;
		const lightTime = this.shot === "lanterna" ? this.shotTime - BRAKE_LIGHT_DELAY : 0;
		this.player.showBrakeLights(THREE.MathUtils.smoothstep(lightTime, 0, BRAKE_LIGHT_RISE));
		if (this.shot === "roda") {
			this.brakeHeat = Math.min(1, this.brakeHeat + deltaTime / BRAKE_WARM_TIME);
			this.player.warmBrakes(this.brakeHeat * BRAKE_SHOW_TEMPERATURE);
		}
		const { throttle, brake, steer, handbrake } = this.controls.frame;
		const driving = throttle + brake + Math.abs(steer) > TAKEOVER_INPUT || handbrake;
		if (driving || this.controls.look.pointerLocked) this.camera.stopInspection();
		// também quando a tecla de câmera encerrou o passeio
		if (this.camera.isInspecting) return;
		this.playing = false;
		this.player.showBrakeLights(0);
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
		// trocar de veículo durante a espera recomeça o passeio: tenta de novo
		while (this.playing && this.camera.isInspecting) if (await this.camera.inspectionRevealTime()) break;
		const dawnPastCar = this.dawn.reveal();
		if (!this.playing) {
			await dawnPastCar;
			return "varredura";
		}
		// de perto, cenário e carro surgem juntos; o disco esquenta à vista, desde que o carro real começa a aparecer
		this.brakeHeat = 0;
		return REAR_SHOTS.includes(this.shot) ? "close-traseiro" : "close-dianteiro";
	}
}
