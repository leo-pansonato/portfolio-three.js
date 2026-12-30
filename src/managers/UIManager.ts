import GameComponent from "../components/GameComponent";
import Player from "../components/Player";
import { VehicleDefinition } from "../data/vehicles";
import { Replay } from "../replay/Replay";
import { metersPerSecondToKmh } from "../ui/format";
import { createHudVehicleSpec } from "../ui/gauge";
import Telltales, { TelltaleInput } from "../ui/telltales";
import { createAssistSettings } from "../vehicle/assists/DriverAssists";
import { MountedHud, mountHud } from "../ui/mountHud";
import type SettingsStore from "../settings/SettingsStore";
import type { SpeedUnit } from "../settings/settings";
import { MenuActions, MountedMenu, mountMenu } from "../ui/menu/mountMenu";
import { VehicleTelemetry } from "../vehicle/VehicleTelemetry";
import { REVERSE_GEAR } from "../vehicle/VehicleState";
import { devMode } from "./DevModeManager";

/** Duração de um aviso passageiro (s) */
const NOTICE_TIME = 2;
/** Duração da ida e volta do ponteiro na partida (s) */
const GAUGE_SWEEP_TIME = 1;

const WHEEL_LABELS = ["DE", "DD", "TE", "TD"];
const WHEEL_COLUMNS = [
	"contact",
	"compression",
	"suspension",
	"longitudinal",
	"lateral",
	"slipRatio",
	"slipAngle",
] as const;
type WheelColumn = (typeof WHEEL_COLUMNS)[number];

/**
 * Gerenciador de interface do usuário
 */
export default class UIManager extends GameComponent {
	/** Intervalo entre atualizações do HUD de dev (s) */
	static readonly DEV_HUD_INTERVAL = 0.1;

	private devOverlay: HTMLElement | null;
	private speedCounter: HTMLElement | null;
	private positionCounter: HTMLElement | null;
	private rotationCounter: HTMLElement | null;
	private wheelAngleCounter: HTMLElement | null;
	private accelerationCounter: HTMLElement | null;
	private engineCounter: HTMLElement | null;
	private wheelCells: Record<WheelColumn, HTMLElement>[] = [];
	private hudTimer = UIManager.DEV_HUD_INTERVAL;
	private recordButton: HTMLButtonElement | null;
	private playButton: HTMLButtonElement | null;
	private replayStatus: HTMLElement | null;
	private lastReplay: Replay | null = null;
	private raceHud: MountedHud | null = null;
	private menu: MountedMenu | null = null;
	/** Tempo da varredura do ponteiro na partida (s) */
	private gaugeSweep = GAUGE_SWEEP_TIME;
	private hudVehicle: Readonly<VehicleDefinition> | null = null;
	private readonly telltales = new Telltales();
	private readonly telltaleInput: TelltaleInput = {
		settings: createAssistSettings(),
		stabilityActing: false,
		tractionActing: false,
		absActing: false,
	};
	/** Dica fixa e tempo restante do aviso que a cobre (s) */
	private hint: string | null = null;
	private noticeTime = 0;
	private notice = "";

	public ui: {
		overlays: { dev: HTMLElement | null };
	};

	constructor() {
		super();
		this.devOverlay = document.getElementById("dev-overlay");
		this.speedCounter = document.getElementById("speed");
		this.positionCounter = document.getElementById("position");
		this.rotationCounter = document.getElementById("rotation");
		this.wheelAngleCounter = document.getElementById("wheel-angle");
		this.accelerationCounter = document.getElementById("acceleration");
		this.engineCounter = document.getElementById("engine");
		this.createWheelTable(document.getElementById("telemetry-wheels"));
		this.recordButton = document.getElementById("replay-record") as HTMLButtonElement | null;
		this.playButton = document.getElementById("replay-play") as HTMLButtonElement | null;
		this.replayStatus = document.getElementById("replay-status");

		this.ui = {
			overlays: {
				dev: this.devOverlay,
			},
		};

		devMode.subscribe("ui-manager", (enabled) => this.onChangeDevMode(enabled));
	}

	private createWheelTable(body: HTMLElement | null): void {
		if (!body) return;
		for (const label of WHEEL_LABELS) {
			const row = document.createElement("tr");
			const name = document.createElement("th");
			name.textContent = label;
			row.appendChild(name);
			const cells = {} as Record<WheelColumn, HTMLElement>;
			for (const column of WHEEL_COLUMNS) {
				const cell = document.createElement("td");
				cells[column] = cell;
				row.appendChild(cell);
			}
			this.wheelCells.push(cells);
			body.appendChild(row);
		}
	}

	/** Liga os botões de gravar/reproduzir do HUD de dev ao veículo do jogador */
	bindReplayControls(player: Player): void {
		this.bindButton(this.recordButton, () => {
			if (player.isRecording) {
				this.lastReplay = player.stopRecording();
			} else {
				player.startRecording();
			}
			this.updateReplayStatus(player);
		});
		this.bindButton(this.playButton, () => {
			if (!this.lastReplay) return;
			player.playReplay(this.lastReplay);
			this.updateReplayStatus(player);
		});
	}

	private bindButton(button: HTMLButtonElement | null, handler: () => void): void {
		if (!button) return;
		button.addEventListener("click", (event) => {
			event.stopPropagation();
			button.blur();
			handler();
		});
	}

	private updateReplayStatus(player: Player): void {
		if (this.recordButton) this.recordButton.textContent = player.isRecording ? "parar" : "gravar";
		if (this.playButton) this.playButton.disabled = !this.lastReplay || player.isRecording;
		if (!this.replayStatus) return;
		if (player.isRecording) this.replayStatus.textContent = `gravando ${player.recordedSteps} passos`;
		else if (player.isReplaying) this.replayStatus.textContent = "reproduzindo";
		else if (this.lastReplay) this.replayStatus.textContent = `${this.lastReplay.stepCount} passos`;
		else this.replayStatus.textContent = "";
	}

	onChangeDevMode(enabled: boolean): void {
		if (this.devOverlay) {
			this.devOverlay.style.display = enabled ? "flex" : "none";
		}
		this.hudTimer = UIManager.DEV_HUD_INTERVAL;
	}

	/** Monta o HUD de corrida (React) no elemento `#hud` */
	mountRaceHud(container = document.getElementById("hud")): void {
		if (!container || this.raceHud) return;
		this.raceHud = mountHud(container);
	}

	disposeRaceHud(): void {
		this.raceHud?.dispose();
		this.raceHud = null;
		this.hudVehicle = null;
	}

	/**
	 * Atualiza o HUD de corrida (por quadro) e as informações do player no HUD de dev (~10 Hz)
	 */
	updatePlayerInfo(deltaTime: number, player: Player): void {
		this.updateRaceHud(deltaTime, player);
		if (!devMode.isEnabled()) return;

		this.hudTimer += deltaTime;
		if (this.hudTimer < UIManager.DEV_HUD_INTERVAL) return;
		this.hudTimer = 0;

		const speed = player.getCurrentSpeed();
		const position = player.getPosition();
		const rotation = player.getRotation();
		const wheelAngle = player.getWheelAngle();

		if (this.speedCounter) this.speedCounter.textContent = `${speed.toFixed(1)} km/h`;

		if (this.positionCounter)
			this.positionCounter.textContent = `X: ${position.x.toFixed(2)} Y: ${position.y.toFixed(2)} Z: ${position.z.toFixed(2)}`;

		if (this.rotationCounter)
			this.rotationCounter.textContent = `X: ${rotation?.x.toFixed(2)} Y: ${rotation?.y.toFixed(2)} Z: ${rotation?.z.toFixed(2)}`;

		if (this.wheelAngleCounter) this.wheelAngleCounter.textContent = wheelAngle.toFixed(2) + "°";

		this.updateTelemetry(player.getTelemetry());
		this.updateReplayStatus(player);
	}

	/** Dica curta no rodapé; null apaga */
	setHint(hint: string | null): void {
		this.hint = hint;
		this.showHint();
	}

	private showHint(): void {
		this.raceHud?.store.setHint(this.noticeTime > 0 ? this.notice : this.hint);
	}

	/** Monta o menu de pausa (React) no elemento `#menu`, fechado */
	mountMenu(settings: SettingsStore, actions: MenuActions, vehicleId: string): MountedMenu | null {
		const container = document.getElementById("menu");
		if (container) this.menu = mountMenu(container, settings, actions, vehicleId);
		return this.menu;
	}

	/** Abre ou fecha o menu de pausa, no lugar do HUD */
	setPaused(paused: boolean): void {
		this.menu?.store.set({ open: paused });
		this.raceHud?.store.setVisible(!paused);
	}

	setSpeedUnit(unit: SpeedUnit): void {
		this.raceHud?.store.setSpeedUnit(unit);
	}

	/** Aviso passageiro no lugar da dica */
	notify(text: string): void {
		this.noticeTime = NOTICE_TIME;
		this.notice = text;
		this.showHint();
	}

	/** Partida: o ponteiro do conta-giros vai ao fim da escala e volta, com o autoteste das luzes */
	sweepGauges(): void {
		this.gaugeSweep = 0;
		this.telltales.startBulbCheck();
	}

	/** Copia marcha, rotação e velocidade da telemetria para o snapshot do HUD */
	private updateRaceHud(deltaTime: number, player: Player): void {
		const hud = this.raceHud;
		if (!hud) return;
		const definition = player.getDefinition();
		if (definition !== this.hudVehicle) {
			this.hudVehicle = definition;
			hud.store.setVehicle(createHudVehicleSpec(definition.powertrain), definition.assists);
		}
		const telemetry = player.getTelemetry();
		const frame = hud.store.frame;
		frame.speedKmh = Math.abs(metersPerSecondToKmh(telemetry.forwardSpeed));
		frame.engineRpm = telemetry.engineRpm;
		if (this.gaugeSweep < GAUGE_SWEEP_TIME) {
			this.gaugeSweep += deltaTime;
			const rise = Math.sin(Math.PI * Math.min(this.gaugeSweep / GAUGE_SWEEP_TIME, 1));
			frame.engineRpm = Math.max(frame.engineRpm, rise * 1.05 * definition.powertrain.revLimitRpm);
		}
		frame.gear = telemetry.gear;
		const assists = player.getAssists();
		const input = this.telltaleInput;
		input.settings = assists.settings;
		input.stabilityActing = assists.stabilityActive;
		input.tractionActing = assists.tractionActive;
		input.absActing = assists.absActive;
		hud.store.setLamps(this.telltales.update(input, deltaTime));
		if (this.noticeTime > 0) {
			this.noticeTime -= deltaTime;
			if (this.noticeTime <= 0) this.showHint();
		}
		hud.store.publish(deltaTime);
	}

	private updateTelemetry(telemetry: Readonly<VehicleTelemetry>): void {
		if (this.accelerationCounter)
			this.accelerationCounter.textContent = `long ${telemetry.longitudinalAccelerationG.toFixed(2)} g  lat ${telemetry.lateralAccelerationG.toFixed(2)} g`;
		if (this.engineCounter) {
			const gear = telemetry.gear === REVERSE_GEAR ? "R" : String(telemetry.gear);
			this.engineCounter.textContent = `${gear}  ${telemetry.engineRpm.toFixed(0)} rpm`;
		}

		const toKiloNewton = telemetry.timeStep > 0 ? 1 / (telemetry.timeStep * 1000) : 0;
		for (let i = 0; i < this.wheelCells.length; i++) {
			const wheel = telemetry.wheels[i];
			const cells = this.wheelCells[i];
			if (!wheel) {
				for (const column of WHEEL_COLUMNS) cells[column].textContent = "-";
				continue;
			}
			cells.contact.textContent = wheel.inContact ? "sim" : "não";
			cells.compression.textContent = (wheel.compression * 1000).toFixed(0);
			cells.suspension.textContent = (wheel.suspensionForce / 1000).toFixed(2);
			cells.longitudinal.textContent = (wheel.forwardImpulse * toKiloNewton).toFixed(2);
			cells.lateral.textContent = (wheel.sideImpulse * toKiloNewton).toFixed(2);
			cells.slipRatio.textContent = (wheel.slipRatio * 100).toFixed(1);
			cells.slipAngle.textContent = ((wheel.slipAngle * 180) / Math.PI).toFixed(1);
		}
	}
}
