import * as THREE from "three";
import { NIGHT_LAYER } from "./layers";
import NightStage from "./NightStage";
import { Pose } from "./VehicleView";

/** Claridade do céu da madrugada (0 = noite, 1 = quase dia) quando ninguém a controla */
const DEFAULT_CLARITY = 0.4;

/**
 * Transição do amanhecer: a madrugada cobre o cenário, que pode mudar à vontade por baixo, e uma onda a partir do
 * veículo o revela, sem tirar o controle de quem dirige. Pode tocar quantas vezes for preciso:
 *
 * Outro veículo (o de luz aparece na hora e a varredura vem sozinha quando o modelo carrega):
 *
 *     dawn.cover();
 *     void player.changeVehicle(id);
 *     await dawn.reveal(); // resolve quando a onda já passou pelo veículo
 *
 * O mesmo veículo em outro lugar:
 *
 *     await player.turnToLight(); // o modelo completo não aparece na madrugada
 *     dawn.cover();
 *     reposicionar();
 *     await dawn.reveal();
 *     player.revealModel();
 */
export default class DawnTransition {
	private phase: "dia" | "madrugada" | "onda" = "dia";
	private clarity: () => number = () => DEFAULT_CLARITY;
	/** Encerra a espera de quem chamou `reveal` */
	private passed: (() => void) | null = null;

	constructor(
		private readonly stage: NightStage,
		private readonly camera: THREE.Camera,
	) {
		stage.visible = false;
	}

	/** A madrugada está na imagem, inteira ou sendo recortada pela onda */
	get active(): boolean {
		return this.phase !== "dia";
	}

	/** @param clarity claridade do céu a cada quadro (ex.: o progresso de um carregamento) */
	cover(clarity: () => number = () => DEFAULT_CLARITY): void {
		this.finishWait();
		this.clarity = clarity;
		this.phase = "madrugada";
		this.stage.reset();
		this.stage.visible = true;
		this.camera.layers.set(NIGHT_LAYER);
	}

	/** O que está por baixo está pronto: abre a onda. Resolve quando ela já se afastou do veículo. */
	reveal(): Promise<void> {
		if (this.phase !== "madrugada") return Promise.resolve();
		this.phase = "onda";
		// as duas camadas juntas: a madrugada fica por cima e a onda a recorta
		this.camera.layers.enable(0);
		this.stage.startWave();
		return new Promise((resolve) => (this.passed = resolve));
	}

	/** Mostra o cenário de uma vez, para usar num corte de câmera */
	drop(): void {
		this.finishWait();
		this.phase = "dia";
		this.stage.visible = false;
		this.camera.layers.set(0);
	}

	/** @param halfLength metade do comprimento do veículo (m) */
	update(deltaTime: number, vehicle: Pose, halfLength: number): void {
		if (!this.active) return;
		this.stage.update(deltaTime, this.clarity(), vehicle, halfLength);
		if (this.stage.isWavePastCar) this.finishWait();
		if (this.stage.finished) this.drop();
	}

	private finishWait(): void {
		this.passed?.();
		this.passed = null;
	}
}
