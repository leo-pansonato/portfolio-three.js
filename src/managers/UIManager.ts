import GameComponent from "../components/GameComponent";
import Player from "../components/Player";
import type ScoreKeeper from "../components/ScoreKeeper";
import type { Progress } from "../game/progress/progress";
import type { RunSummary } from "../ui/score/scoreView";
import { VehicleDefinition } from "../data/vehicles";
import { metersPerSecondToKmh } from "../ui/format";
import { createHudVehicleSpec } from "../ui/gauge";
import HudPresence from "../ui/HudPresence";
import Telltales, { TelltaleInput } from "../ui/telltales";
import { createAssistSettings } from "../vehicle/assists/DriverAssists";
import { MountedHud, mountHud } from "../ui/mountHud";
import type ProgressStore from "../persistence/ProgressStore";
import type SettingsStore from "../settings/SettingsStore";
import type { HudMode } from "../settings/settings";
import type { UnitSettings } from "../settings/units";
import { MenuActions, MountedMenu, mountMenu } from "../ui/menu/mountMenu";
import type { PadInput, TouchInput } from "../input/InputManager";
import type { PromptSource } from "../ui/prompts/Prompt";
import type { TelemetryPageId } from "../ui/telemetry/pages";
import type { GarageControls } from "../ui/garage/GarageScreen";
import type { PerformanceReading, TelemetrySource } from "../ui/telemetry/TelemetryFeed";

/** Duração de um aviso passageiro (s) */
const NOTICE_TIME = 2;
/** Tempo do resultado de uma corrida na tela (s) */
const SUMMARY_TIME = 6;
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
	/** Quanto do painel o jogador quer ver */
	hudMode: HudMode = "auto";
	private readonly presence = new HudPresence();
	/** Dica fixa e tempo restante do aviso que a cobre (s) */
	private hint: string | null = null;
	private noticeTime = 0;
	private notice = "";
	private summaryTime = 0;

	/** @param readPerformance medição do quadro, para a página de desempenho */
	constructor(private readonly readPerformance: () => PerformanceReading) {
		super();
	}

	/** Monta o HUD de corrida (React) no elemento `#hud` */
	mountRaceHud(prompts: PromptSource, input: TouchInput, container = document.getElementById("hud")): void {
		if (!container || this.raceHud) return;
		this.raceHud = mountHud(container, prompts, input);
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

	/** Placar da corrida de pontos (por quadro, antes de `updatePlayerInfo`) */
	updateScore(deltaTime: number, { run, interior, manual }: ScoreKeeper): void {
		const store = this.raceHud?.store;
		if (!store) return;
		store.setScore(run, interior, manual);
		if (this.summaryTime > 0 && (this.summaryTime -= deltaTime) <= 0) store.setSummary(null);
	}

	/** Resultado da corrida que terminou; some sozinho ou quando outra começa */
	showSummary(summary: RunSummary): void {
		this.summaryTime = SUMMARY_TIME;
		this.raceHud?.store.setSummary(summary);
	}

	/** @param index do carro na pista; null enquanto é medido */
	setBestRuns(runs: Progress["runs"], index: number | null): void {
		this.raceHud?.store.setBestRuns(runs, index);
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
		garage: GarageControls,
		vehicleId: string,
		input: PadInput,
	): MountedMenu | null {
		const container = document.getElementById("menu");
		if (container) this.menu = mountMenu(container, settings, progress, actions, garage, vehicleId, input);
		return this.menu;
	}

	/** Rola a tela aberta: o analógico direito não depende do foco */
	scroll(pixels: number): void {
		if (pixels !== 0) document.querySelector(".menu-panel, .tuning-sheet")?.scrollBy(0, pixels);
	}

	/** O que ocupa a tela: o menu de pausa, a garagem ou o painel do carro */
	show(screen: "menu" | "garage" | "hud"): void {
		const open = screen === "menu";
		// fechado, o menu esquece o carro que mostrava
		this.menu?.store.set(open ? { open } : { open, viewedId: null });
		this.raceHud?.store.setVisible(screen === "hud");
	}

	setUnits(units: UnitSettings): void {
		this.raceHud?.store.setUnits(units);
	}

	/** Aviso passageiro no lugar da dica */
	notify(text: string): void {
		this.noticeTime = NOTICE_TIME;
		this.notice = text;
		this.showHint();
	}

	/** Partida: o ponteiro do conta-giros vai ao fim da escala e volta, com o autoteste das luzes */
	sweepGauges(): void {
		this.presence.wake();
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
		const calm = this.presence.update(Math.abs(telemetry.forwardSpeed), player.getInput().throttle, deltaTime);
		const racing = hud.store.getState().score !== null;
		if (this.hudMode !== "auto") hud.store.setDisplay(this.hudMode);
		else hud.store.setDisplay(calm && !racing ? "calm" : "full");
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
		source.units = this.raceHud!.store.getState().units;
		source.readPerformance = this.readPerformance;
		this.raceHud!.store.telemetry.update(deltaTime, source);
	}
}
