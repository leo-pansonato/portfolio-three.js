import { TOUCH_SCHEMES, TouchScheme } from "../input/TouchDriving";
import { CameraMode, VEHICLE_DEFINITIONS } from "../data/vehicles";
import { DEFAULT_INPUT_BINDINGS, DrivingControl, INPUT_ACTIONS, InputAction, PadControl } from "../input/InputBindings";
import { isPadLayout, PAD_FAMILIES, PadFamily, PadLayout } from "../input/padLayout";
import { DEFAULT_STEERING, SteeringSettings } from "../input/steering";
import { TRAFFIC_LEVEL_IDS, TrafficLevel } from "../data/traffic/trafficCars";
import { RUN_MODE_IDS, RunMode } from "../game/scoring/rules";
import { MAX_ROAD_SEED, TRACK_IDS, TrackId } from "../data/world/tracks";
import {
	ANTIALIASING,
	GRAPHICS_PRESET_IDS,
	GRAPHICS_PRESETS,
	GraphicsDetail,
	GraphicsPreset,
	MOTION_BLUR,
	REFLECTIONS,
	SHADOW_DISTANCES,
	SHADOW_LEVELS,
	TEXTURE_FILTERS,
	TEXTURE_LEVELS,
	VEGETATION_LEVELS,
} from "../render/graphicsOptions";
import { TELEMETRY_PAGES, TelemetryPageId } from "../ui/telemetry/pages";
import { CounterSteerSettings, DEFAULT_COUNTER_STEER } from "../vehicle/assists/counterSteer";
import { TRANSMISSION_MODES } from "../vehicle/GearSelector";
import { LANDSCAPE_IDS, LandscapeId } from "../data/biomes/biomes";
import { isPadButton } from "./padButtons";
import { METRIC_UNITS, UnitSettings, UNITS } from "./units";
import { createVehicleSettings, VehicleSettings } from "../vehicle/VehicleSettings";

/** Automático: no passeio fica só a velocidade */
export const HUD_MODES = ["auto", "full", "off"] as const;
export type HudMode = (typeof HUD_MODES)[number];

export type BoundControl = DrivingControl | InputAction;

/** Escolhas do jogador, guardadas entre as visitas. Cada mudança gera um objeto novo; não altere no lugar. */
export interface GameSettings {
	readonly game: {
		readonly vehicleId: string;
		readonly trackId: TrackId;
		/** Qual das estradas sem fim: o mesmo número dá sempre a mesma estrada */
		readonly roadSeed: number;
		/** Por onde as estradas sem fim passam */
		readonly landscape: LandscapeId;
		/** Carros na rodovia */
		readonly traffic: TrafficLevel;
		/** Corrida de pontos nas estradas sem fim */
		readonly scoring: RunMode | "off";
	};
	/** Unidades de medida na tela */
	readonly units: UnitSettings;
	/** Quanto do painel aparece ao dirigir */
	readonly hud: {
		readonly mode: HudMode;
	};
	/** Páginas de telemetria sobre a pista */
	readonly telemetry: {
		readonly open: boolean;
		readonly page: TelemetryPageId;
	};
	/** Aba Testes: experimentos que não fazem parte do progresso */
	readonly tests: {
		/** Colisores e cascatas de sombra em linhas */
		readonly debugLines: boolean;
	};
	readonly camera: {
		readonly mode: CameraMode;
		/** Fator sobre a sensibilidade padrão do mouse e do analógico */
		readonly sensitivity: number;
		readonly invertY: boolean;
		/** O campo de visão abre com a velocidade */
		readonly dynamicFov: boolean;
		/** Tremor da câmera em piso áspero (0–1) */
		readonly shake: number;
		/** Horizonte nivelado nas câmeras internas */
		readonly stableHorizon: boolean;
	};
	/** Resposta da direção no teclado e no controle */
	readonly steering: Readonly<SteeringSettings>;
	/** Ajuste fino do contraesterço automático; ligar ou não é de cada carro */
	readonly counterSteer: Readonly<CounterSteerSettings>;
	readonly graphics: {
		/** Os itens de um nível pronto seguem sempre a definição atual dele; `detail` só vale na personalizada */
		readonly quality: GraphicsPreset | "personalizada";
		readonly detail: GraphicsDetail;
		/** Fração da resolução da tela */
		readonly resolutionScale: number;
		readonly adaptiveResolution: boolean;
		/** Máximo de quadros por segundo; 0 = o da tela */
		readonly frameLimit: number;
		/** Fator sobre a exposição padrão */
		readonly brightness: number;
	};
	/** Volumes de 0 a 1 */
	readonly audio: {
		readonly muted: boolean;
		readonly master: number;
		readonly engine: number;
		readonly surface: number;
	};
	/** Teclas trocadas pelo jogador (`KeyboardEvent.key` em minúsculas); o que falta usa o padrão */
	readonly keys: Readonly<Partial<Record<BoundControl, string>>>;
	readonly pad: {
		/** Botões trocados pelo jogador; o que falta usa o padrão, e −1 deixa o comando sem botão */
		readonly buttons: Readonly<Partial<Record<PadControl, number>>>;
		/** De que controle são os símbolos na tela */
		readonly symbols: PadFamily | "auto";
		/** Força da vibração (0–1) */
		readonly rumble: number;
		/** Botões ensinados pelo jogador, pelo nome do controle */
		readonly layouts: Readonly<Record<string, PadLayout>>;
	};
	/** Controles na tela do celular */
	readonly touch: {
		readonly scheme: TouchScheme;
		readonly autoThrottle: boolean;
		/** Pedais à esquerda e direção à direita */
		readonly mirrored: boolean;
		/** Fatores sobre o padrão */
		readonly size: number;
		readonly sensitivity: number;
		/** Opacidade dos botões (0–1) */
		readonly opacity: number;
		readonly vibration: boolean;
		readonly fullscreen: boolean;
	};
	/** Eletrônica e câmbio de cada carro do catálogo, por id */
	readonly vehicles: Readonly<Record<string, Readonly<VehicleSettings>>>;
}

export const RESOLUTION_RANGE = [0.5, 1.5] as const;
export const BRIGHTNESS_RANGE = [0.7, 1.3] as const;
export const FRAME_LIMITS = [0, 30, 60, 120] as const;
export const SENSITIVITY_RANGE = [0.3, 2] as const;
export const STEERING_RANGES = { speed: [0.5, 2], stickCurve: [1, 3], deadzone: [0, 0.3] } as const;
export const TOUCH_RANGES = { size: [0.8, 1.4], sensitivity: [0.5, 2], opacity: [0.2, 1] } as const;
export const COUNTER_STEER_RANGES = { strength: [0.3, 1], speed: [0.5, 2], authority: [0.3, 1.5] } as const;

export const DEFAULT_SETTINGS: GameSettings = {
	game: {
		vehicleId: "bmw_f82",
		trackId: "patio",
		roadSeed: 1,
		landscape: "jornada",
		traffic: "normal",
		scoring: "livre",
	},
	units: METRIC_UNITS,
	hud: { mode: "auto" },
	telemetry: { open: false, page: "geral" },
	tests: { debugLines: false },
	camera: {
		mode: CameraMode.THIRD_PERSON,
		sensitivity: 1,
		invertY: false,
		dynamicFov: true,
		shake: 0.4,
		stableHorizon: false,
	},
	steering: DEFAULT_STEERING,
	counterSteer: DEFAULT_COUNTER_STEER,
	graphics: {
		quality: "media",
		detail: GRAPHICS_PRESETS.media,
		resolutionScale: 1,
		adaptiveResolution: true,
		frameLimit: 0,
		brightness: 1,
	},
	audio: { muted: false, master: 1, engine: 1, surface: 1 },
	keys: {},
	pad: { buttons: {}, symbols: "auto", rumble: 0.7, layouts: {} },
	touch: {
		scheme: "arrastar",
		autoThrottle: false,
		mirrored: false,
		size: 1,
		sensitivity: 1,
		opacity: 0.75,
		vibration: true,
		fullscreen: true,
	},
	vehicles: perVehicle(createVehicleSettings),
};

/** Ponto de partida no celular: imagem mais leve e, para não esquentar, 60 quadros também nas telas de 120 Hz */
export const HANDHELD_SETTINGS: GameSettings = {
	...DEFAULT_SETTINGS,
	graphics: { ...DEFAULT_SETTINGS.graphics, quality: "baixa", detail: GRAPHICS_PRESETS.baixa, frameLimit: 60 },
};

type Raw = Record<string, unknown>;

function perVehicle<T>(create: (id: string) => T): Record<string, T> {
	return Object.fromEntries(Object.keys(VEHICLE_DEFINITIONS).map((id) => [id, create(id)]));
}

/** Converte o que estava guardado em configurações válidas: cada valor estranho ou ausente volta ao padrão */
export function parseSettings(value: unknown): GameSettings {
	const raw = section(value);
	const game = section(raw.game);
	const telemetry = section(raw.telemetry);
	const tests = section(raw.tests);
	const camera = section(raw.camera);
	const steering = section(raw.steering);
	const counterSteer = section(raw.counterSteer);
	const graphics = section(raw.graphics);
	const audio = section(raw.audio);
	const pad = section(raw.pad);
	const touch = section(raw.touch);
	const vehicles = section(raw.vehicles);
	const base = DEFAULT_SETTINGS;
	return {
		game: {
			vehicleId: oneOf(game.vehicleId, Object.keys(VEHICLE_DEFINITIONS), base.game.vehicleId),
			trackId: oneOf(game.trackId, TRACK_IDS, base.game.trackId),
			roadSeed: Math.floor(ranged(game.roadSeed, 1, MAX_ROAD_SEED, base.game.roadSeed)),
			landscape: oneOf(game.landscape, LANDSCAPE_IDS, base.game.landscape),
			traffic: oneOf(game.traffic, TRAFFIC_LEVEL_IDS, base.game.traffic),
			scoring: oneOf(game.scoring, ["off", ...RUN_MODE_IDS], base.game.scoring),
		},
		// a de velocidade já esteve em `game`
		units: parseUnits({ speed: game.speedUnit, ...section(raw.units) }),
		hud: { mode: oneOf(section(raw.hud).mode, HUD_MODES, base.hud.mode) },
		telemetry: {
			open: flag(telemetry.open, base.telemetry.open),
			page: oneOf(
				telemetry.page,
				TELEMETRY_PAGES.map(({ id }) => id),
				base.telemetry.page,
			),
		},
		tests: {
			debugLines: flag(tests.debugLines, base.tests.debugLines),
		},
		camera: {
			mode: oneOf(camera.mode, Object.values(CameraMode), base.camera.mode),
			sensitivity: ranged(camera.sensitivity, ...SENSITIVITY_RANGE, base.camera.sensitivity),
			invertY: flag(camera.invertY, base.camera.invertY),
			dynamicFov: flag(camera.dynamicFov, base.camera.dynamicFov),
			shake: ranged(camera.shake, 0, 1, base.camera.shake),
			stableHorizon: flag(camera.stableHorizon, base.camera.stableHorizon),
		},
		steering: {
			speed: ranged(steering.speed, ...STEERING_RANGES.speed, base.steering.speed),
			stickCurve: ranged(steering.stickCurve, ...STEERING_RANGES.stickCurve, base.steering.stickCurve),
			deadzone: ranged(steering.deadzone, ...STEERING_RANGES.deadzone, base.steering.deadzone),
		},
		counterSteer: {
			strength: ranged(counterSteer.strength, ...COUNTER_STEER_RANGES.strength, base.counterSteer.strength),
			speed: ranged(counterSteer.speed, ...COUNTER_STEER_RANGES.speed, base.counterSteer.speed),
			authority: ranged(counterSteer.authority, ...COUNTER_STEER_RANGES.authority, base.counterSteer.authority),
		},
		graphics: {
			...parseQuality(graphics),
			resolutionScale: ranged(graphics.resolutionScale, ...RESOLUTION_RANGE, base.graphics.resolutionScale),
			adaptiveResolution: flag(graphics.adaptiveResolution, base.graphics.adaptiveResolution),
			frameLimit: FRAME_LIMITS.find((limit) => limit === graphics.frameLimit) ?? base.graphics.frameLimit,
			brightness: ranged(graphics.brightness, ...BRIGHTNESS_RANGE, base.graphics.brightness),
		},
		audio: {
			muted: flag(audio.muted, base.audio.muted),
			master: ranged(audio.master, 0, 1, base.audio.master),
			engine: ranged(audio.engine, 0, 1, base.audio.engine),
			surface: ranged(audio.surface, 0, 1, base.audio.surface),
		},
		keys: parseKeys(section(raw.keys)),
		pad: {
			buttons: parseButtons(section(pad.buttons)),
			symbols: oneOf(pad.symbols, ["auto", ...PAD_FAMILIES], base.pad.symbols),
			rumble: ranged(pad.rumble, 0, 1, base.pad.rumble),
			layouts: Object.fromEntries(Object.entries(section(pad.layouts)).filter(isLayoutEntry)),
		},
		touch: {
			scheme: oneOf(touch.scheme, TOUCH_SCHEMES, base.touch.scheme),
			autoThrottle: flag(touch.autoThrottle, base.touch.autoThrottle),
			mirrored: flag(touch.mirrored, base.touch.mirrored),
			size: ranged(touch.size, ...TOUCH_RANGES.size, base.touch.size),
			sensitivity: ranged(touch.sensitivity, ...TOUCH_RANGES.sensitivity, base.touch.sensitivity),
			opacity: ranged(touch.opacity, ...TOUCH_RANGES.opacity, base.touch.opacity),
			vibration: flag(touch.vibration, base.touch.vibration),
			fullscreen: flag(touch.fullscreen, base.touch.fullscreen),
		},
		vehicles: Object.fromEntries(
			Object.entries(base.vehicles).map(([id, fallback]) => {
				const vehicle = section(vehicles[id]);
				return [
					id,
					{
						abs: flag(vehicle.abs, fallback.abs),
						traction: flag(vehicle.traction, fallback.traction),
						stability: oneOf(vehicle.stability, ["normal", "sport", "off"], fallback.stability),
						steering: flag(vehicle.steering, fallback.steering),
						counterSteer: flag(vehicle.counterSteer, fallback.counterSteer),
						transmission: oneOf(vehicle.transmission, TRANSMISSION_MODES, fallback.transmission),
					},
				];
			}),
		),
	};
}

function parseQuality(raw: Raw): Pick<GameSettings["graphics"], "quality" | "detail"> {
	const quality = oneOf(raw.quality, [...GRAPHICS_PRESET_IDS, "personalizada"], DEFAULT_SETTINGS.graphics.quality);
	if (quality !== "personalizada") return { quality, detail: GRAPHICS_PRESETS[quality] };
	const detail = section(raw.detail);
	const base = DEFAULT_SETTINGS.graphics.detail;
	const level = <T extends object>(value: unknown, levels: T, fallback: keyof T & string) =>
		oneOf(value, Object.keys(levels) as (keyof T & string)[], fallback);
	return {
		quality,
		detail: {
			textures: level(detail.textures, TEXTURE_LEVELS, base.textures),
			filter: level(detail.filter, TEXTURE_FILTERS, base.filter),
			vegetation: level(detail.vegetation, VEGETATION_LEVELS, base.vegetation),
			shadows: level(detail.shadows, SHADOW_LEVELS, base.shadows),
			shadowDistance: level(detail.shadowDistance, SHADOW_DISTANCES, base.shadowDistance),
			antialiasing: level(detail.antialiasing, ANTIALIASING, base.antialiasing),
			motionBlur: level(detail.motionBlur, MOTION_BLUR, base.motionBlur),
			reflections: level(detail.reflections, REFLECTIONS, base.reflections),
			bloom: flag(detail.bloom, base.bloom),
			highDensity: flag(detail.highDensity, base.highDensity),
		},
	};
}

function parseUnits(raw: Raw): UnitSettings {
	const unit = <K extends keyof UnitSettings>(kind: K) =>
		oneOf(raw[kind], Object.keys(UNITS[kind]) as UnitSettings[K][], METRIC_UNITS[kind]);
	return {
		speed: unit("speed"),
		temperature: unit("temperature"),
		power: unit("power"),
		torque: unit("torque"),
		weight: unit("weight"),
	};
}

function parseKeys(raw: Raw): GameSettings["keys"] {
	const keys: Partial<Record<BoundControl, string>> = {};
	const taken = new Set<string>();
	for (const control of Object.keys(DEFAULT_INPUT_BINDINGS.keys) as BoundControl[]) {
		const key = raw[control];
		if (typeof key !== "string" || key === "" || key !== key.toLowerCase() || taken.has(key)) continue;
		taken.add(key);
		keys[control] = key;
	}
	return keys;
}

function parseButtons(raw: Raw): GameSettings["pad"]["buttons"] {
	const buttons: Partial<Record<PadControl, number>> = {};
	const taken = new Set<number>();
	for (const control of ["throttle", "brake", "handbrake", "boost", ...INPUT_ACTIONS] as const) {
		const button = raw[control];
		if (!isPadButton(button) || taken.has(button)) continue;
		if (button >= 0) taken.add(button);
		buttons[control] = button;
	}
	return buttons;
}

function isLayoutEntry(entry: [string, unknown]): entry is [string, PadLayout] {
	return isPadLayout(entry[1]);
}

function section(value: unknown): Raw {
	return typeof value === "object" && value !== null ? (value as Raw) : {};
}

function flag(value: unknown, fallback: boolean): boolean {
	return typeof value === "boolean" ? value : fallback;
}

function ranged(value: unknown, min: number, max: number, fallback: number): number {
	return typeof value === "number" && value >= min && value <= max ? value : fallback;
}

function oneOf<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
	return options.includes(value as T) ? (value as T) : fallback;
}
