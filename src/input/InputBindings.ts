import { PAD } from "./padLayout";

/** Controles contínuos do veículo (viram o InputFrame) */
export type DrivingControl = "throttle" | "brake" | "left" | "right" | "handbrake" | "boost";

/** O que um botão do controle pode fazer; a direção é do analógico */
export type PadControl = Exclude<DrivingControl, "left" | "right"> | InputAction;

/** Ações discretas, emitidas uma vez ao pressionar (InputManager.on) */
export type InputAction =
	| "togglePause"
	| "toggleTelemetry"
	| "cycleHud"
	| "previousTelemetryPage"
	| "nextTelemetryPage"
	| "cycleCamera"
	| "resetCamera"
	| "selectVehicle1"
	| "selectVehicle2"
	| "resetVehicle"
	| "shiftUp"
	| "shiftDown"
	| "toggleTransmission"
	| "toggleAudio"
	| "cycleStability"
	| "toggleTraction"
	| "toggleAbs";

export const INPUT_ACTIONS: readonly InputAction[] = [
	"togglePause",
	"toggleTelemetry",
	"cycleHud",
	"previousTelemetryPage",
	"nextTelemetryPage",
	"cycleCamera",
	"resetCamera",
	"selectVehicle1",
	"selectVehicle2",
	"resetVehicle",
	"shiftUp",
	"shiftDown",
	"toggleTransmission",
	"toggleAudio",
	"cycleStability",
	"toggleTraction",
	"toggleAbs",
];

/** Mapeamento de dispositivos como dados. Teclas em minúsculas, como `KeyboardEvent.key`. */
export interface InputBindings {
	readonly keys: Readonly<Record<DrivingControl | InputAction, readonly string[]>>;
	/** Índices de botão no mapeamento padrão da Gamepad API (`PAD`) */
	readonly gamepadButtons: Readonly<Partial<Record<PadControl, number>>>;
	/** Botões do mouse (`MouseEvent.button`) que emitem ações */
	readonly mouseButtons: Readonly<Partial<Record<InputAction, number>>>;
	readonly gamepad: {
		readonly steerAxis: number;
		/** Limiar dos gatilhos (0–1) */
		readonly deadzone: number;
		/** Eixos do analógico da câmera (horizontal: +1 direita; vertical: +1 baixo) */
		readonly lookAxisX: number;
		readonly lookAxisY: number;
		/** Zona morta radial do analógico da câmera (0–1, reescalada) */
		readonly lookDeadzone: number;
		/** Expoente da curva de resposta depois da zona morta (1 = linear) */
		readonly lookExponent: number;
		/** Taxa com o analógico no fim de curso (rad/s) */
		readonly lookMaxRate: number;
	};
}

export const DEFAULT_INPUT_BINDINGS: InputBindings = {
	keys: {
		togglePause: ["escape"],
		toggleTelemetry: ["f2"],
		cycleHud: ["h"],
		previousTelemetryPage: ["pageup"],
		nextTelemetryPage: ["pagedown"],
		cycleCamera: ["c", "v"],
		resetCamera: [],
		selectVehicle1: ["1"],
		selectVehicle2: ["2"],
		resetVehicle: ["r"],
		shiftUp: ["e"],
		shiftDown: ["q"],
		toggleTransmission: ["g"],
		toggleAudio: ["m"],
		cycleStability: ["t"],
		toggleTraction: ["y"],
		toggleAbs: ["b"],
		throttle: ["arrowup", "w"],
		brake: ["arrowdown", "s"],
		left: ["arrowleft", "a"],
		right: ["arrowright", "d"],
		handbrake: [" "],
		boost: ["shift"],
	},
	gamepadButtons: {
		throttle: PAD.r2,
		brake: PAD.l2,
		togglePause: PAD.start,
		handbrake: PAD.south,
		boost: PAD.r1,
		shiftUp: PAD.east,
		shiftDown: PAD.west,
		cycleCamera: PAD.north,
		resetCamera: PAD.r3,
		resetVehicle: PAD.select,
		nextTelemetryPage: PAD.up,
		toggleTelemetry: PAD.down,
		selectVehicle1: PAD.left,
		selectVehicle2: PAD.right,
	},
	mouseButtons: {
		resetCamera: 1, // clique da roda
	},
	gamepad: {
		steerAxis: 0, // analógico esquerdo, horizontal
		deadzone: 0.15,
		lookAxisX: 2, // analógico direito, horizontal
		lookAxisY: 3, // analógico direito, vertical
		lookDeadzone: 0.15,
		lookExponent: 2,
		lookMaxRate: 3,
	},
};
