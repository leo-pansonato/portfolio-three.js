import GameComponent from "../components/GameComponent";
import Player from "../components/Player";
import { VehicleDefinition } from "../data/vehicles";
import { metersPerSecondToKmh } from "../ui/format";
import { createHudVehicleSpec } from "../ui/gauge";
import Telltales, { TelltaleInput } from "../ui/telltales";
import { createAssistSettings } from "../vehicle/assists/DriverAssists";
import { MountedHud, mountHud } from "../ui/mountHud";
import type ProgressStore from "../persistence/ProgressStore";
import type SettingsStore from "../settings/SettingsStore";
import type { SpeedUnit } from "../settings/settings";
import { MenuActions, MountedMenu, mountMenu } from "../ui/menu/mountMenu";
import type { TelemetryPageId } from "../ui/telemetry/pages";
import type { PerformanceReading, TelemetrySource } from "../ui/telemetry/TelemetryFeed";

/** Duração de um aviso passageiro (s) */
const NOTICE_TIME = 2;
/** Duração da ida e volta do ponteiro na partida (s) */
const GAUGE_SWEEP_TIME = 1;

/**
 * Gerenciador de interface do usuário
 */
export default class UIManager extends GameComponent {
	private raceHud: MountedHud | null = null;
	private telemetrySource: TelemetrySource | null = null;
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

	/** @param readPerformance medição do quadro, para a página de desempenho */
	constructor(private readonly readPerformance: () => PerformanceReading) {
		super();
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

	/** Atualiza o conta-giros ou a página de telemetria aberta (por quadro) */
	updatePlayerInfo(deltaTime: number, player: Player): void {
		this.updateRaceHud(deltaTime, player);
		if (this.raceHud?.store.getState().telemetryPage) this.updateTelemetry(deltaTime, player);
	}

	/** Abre uma página de telemetria no lugar do conta-giros; null fecha */
	setTelemetryPage(page: TelemetryPageId | null): void {
		this.raceHud?.store.setTelemetryPage(page);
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
	mountMenu(
		settings: SettingsStore,
		progress: ProgressStore,
		actions: MenuActions,
		vehicleId: string,
	): MountedMenu | null {
		const container = document.getElementById("menu");
		if (container) this.menu = mountMenu(container, settings, progress, actions, vehicleId);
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
		frame.refusedShifts = player.refusedShifts;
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

	private updateTelemetry(deltaTime: number, player: Player): void {
		const source = (this.telemetrySource ??= {} as TelemetrySource);
		source.telemetry = player.getTelemetry();
		source.definition = player.getDefinition();
		source.assists = player.getAssists();
		source.settings = player.settings;
		source.input = player.getInput();
		source.position = player.chassisPose.position;
		source.speedUnit = this.raceHud!.store.getState().speedUnit;
		source.readPerformance = this.readPerformance;
		this.raceHud!.store.telemetry.update(deltaTime, source);
	}
}
