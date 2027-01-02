import { EMPTY_PROGRESS, Progress } from "../game/progress/progress";
import type ScoreRun from "../game/scoring/ScoreRun";
import { CarRecords, NO_RECORDS, RunSummary, ScoreView, viewScore } from "./score/scoreView";
import { VehicleAssistsConfig } from "../data/vehicles/types";
import { HudVehicleSpec } from "./gauge";
import { LAMPS_IDLE, LampStates } from "./telltales";
import { METRIC_UNITS, UnitSettings } from "../settings/units";
import type { TelemetryPageId } from "./telemetry/pages";
import TelemetryFeed from "./telemetry/TelemetryFeed";

/** Snapshot por quadro escrito pelo jogo e só lido pela UI (reaproveitado, sem alocação) */
export interface HudFrame {
	/** Velocidade (km/h, não negativa) */
	speedKmh: number;
	/** Rotação do motor (rpm) */
	engineRpm: number;
	/** Marcha: 1…n à frente, 0 ponto morto, −1 ré */
	gear: number;
	/** Trocas recusadas pelo câmbio desde que o veículo entrou */
	refusedShifts: number;
}

export type HudDisplay = "full" | "calm" | "off";

/** Estado discreto: cada mudança gera um objeto novo e um render do React */
export interface HudState {
	readonly visible: boolean;
	/** Painel inteiro, só a velocidade ou nada */
	readonly display: HudDisplay;
	readonly reducedMotion: boolean;
	readonly units: UnitSettings;
	readonly spec: HudVehicleSpec | null;
	/** Nomes da eletrônica no carro real; null = sem luzes de assistência */
	readonly assists: Readonly<VehicleAssistsConfig> | null;
	/** Luzes do painel */
	readonly lamps: LampStates;
	/** Página de telemetria no lugar do conta-giros; null = fechada */
	readonly telemetryPage: TelemetryPageId | null;
	/** Placar da corrida de pontos; null = fora de corrida */
	readonly score: ScoreView | null;
	/** Resultado da corrida que acabou de terminar */
	readonly summary: RunSummary | null;
	/** Melhores corridas na classe do carro na pista */
	readonly bestRuns: Progress["runs"];
	/** Maior pontuação do carro na pista, em cada modo */
	readonly carRecords: CarRecords;
	/** Índice do carro na pista; null enquanto é medido */
	readonly carIndex: number | null;
	/** Dica curta no rodapé; null = nenhuma */
	readonly hint: string | null;
	readonly gear: number;
	/** Marcha anterior à última troca (direção da animação) */
	readonly previousGear: number;
	readonly refusedShifts: number;
}

export type HudFrameListener = (frame: Readonly<HudFrame>, dt: number) => void;

/**
 * Ponte entre o loop do jogo e o React: o estado discreto é assinado com `useSyncExternalStore`,
 * os valores contínuos chegam aos componentes por `onFrame`, sem render.
 */
export default class HudStore {
	readonly frame: HudFrame = { speedKmh: 0, engineRpm: 0, gear: 1, refusedShifts: 0 };
	readonly telemetry = new TelemetryFeed();
	/** Corrida em curso: os componentes leem dela o que muda a cada quadro */
	run: ScoreRun | null = null;
	private state: HudState;
	private listeners: (() => void)[] = [];
	private frameListeners: HudFrameListener[] = [];

	constructor(reducedMotion = false) {
		this.state = {
			visible: true,
			display: "full",
			reducedMotion,
			units: METRIC_UNITS,
			spec: null,
			assists: null,
			lamps: LAMPS_IDLE,
			telemetryPage: null,
			score: null,
			summary: null,
			bestRuns: EMPTY_PROGRESS.runs,
			carRecords: NO_RECORDS,
			carIndex: null,
			hint: null,
			gear: 1,
			previousGear: 1,
			refusedShifts: 0,
		};
	}

	readonly getState = (): HudState => this.state;

	readonly subscribe = (listener: () => void): (() => void) => {
		this.listeners.push(listener);
		return () => {
			this.listeners = this.listeners.filter((other) => other !== listener);
		};
	};

	onFrame(listener: HudFrameListener): () => void {
		this.frameListeners.push(listener);
		return () => {
			this.frameListeners = this.frameListeners.filter((other) => other !== listener);
		};
	}

	setVehicle(spec: HudVehicleSpec, assists: Readonly<VehicleAssistsConfig> | null = null): void {
		if (this.state.spec === spec) return;
		this.update({ ...this.state, spec, assists });
	}

	setVisible(visible: boolean): void {
		if (this.state.visible === visible) return;
		this.update({ ...this.state, visible });
	}

	setDisplay(display: HudDisplay): void {
		if (this.state.display === display) return;
		this.update({ ...this.state, display });
	}

	setUnits(units: UnitSettings): void {
		if (this.state.units === units) return;
		this.update({ ...this.state, units });
	}

	setLamps(lamps: LampStates): void {
		if (this.state.lamps === lamps) return;
		this.update({ ...this.state, lamps });
	}

	setTelemetryPage(telemetryPage: TelemetryPageId | null): void {
		if (this.state.telemetryPage === telemetryPage) return;
		this.update({ ...this.state, telemetryPage });
	}

	setScore(run: ScoreRun): void {
		this.run = run;
		const { score: now, bestRuns, summary } = this.state;
		const score = viewScore(now, run, bestRuns[run.mode]);
		if (score === now) return;
		this.update({ ...this.state, score, summary: score ? null : summary });
	}

	setSummary(summary: RunSummary | null): void {
		if (this.state.summary === summary) return;
		this.update({ ...this.state, score: null, summary });
	}

	setBestRuns(bestRuns: Progress["runs"], carRecords: CarRecords, carIndex: number | null): void {
		this.update({ ...this.state, bestRuns, carRecords, carIndex });
	}

	setHint(hint: string | null): void {
		if (this.state.hint === hint) return;
		this.update({ ...this.state, hint });
	}

	setReducedMotion(reducedMotion: boolean): void {
		if (this.state.reducedMotion === reducedMotion) return;
		this.update({ ...this.state, reducedMotion });
	}

	/** Publica o `frame` do quadro: atualiza o estado discreto da marcha e chama os ouvintes de quadro */
	publish(dt: number): void {
		if (this.frame.gear !== this.state.gear)
			this.update({ ...this.state, gear: this.frame.gear, previousGear: this.state.gear });
		if (this.frame.refusedShifts !== this.state.refusedShifts)
			this.update({ ...this.state, refusedShifts: this.frame.refusedShifts });
		const listeners = this.frameListeners;
		for (let i = 0; i < listeners.length; i++) listeners[i](this.frame, dt);
	}

	private update(state: HudState): void {
		this.state = state;
		const listeners = this.listeners;
		for (let i = 0; i < listeners.length; i++) listeners[i]();
	}
}
