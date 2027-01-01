import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_INPUT_BINDINGS, InputAction } from "../../src/input/InputBindings";
import InputManager from "../../src/input/InputManager";
import { createPad, FakePad } from "../support/pads";

type Listener = (e: any) => void;

class FakeTarget {
	private listeners = new Map<string, Listener[]>();
	addEventListener(type: string, listener: Listener): void {
		const list = this.listeners.get(type) ?? [];
		list.push(listener);
		this.listeners.set(type, list);
	}
	dispatch(type: string, event: object = {}): void {
		for (const listener of this.listeners.get(type) ?? []) listener({ preventDefault() {}, ...event });
	}
}

let doc: FakeTarget & { body: object; pointerLockElement: object | null };
let pads: (FakePad | null)[];

beforeEach(() => {
	doc = Object.assign(new FakeTarget(), { body: {}, pointerLockElement: null });
	pads = [];
	vi.stubGlobal("document", doc);
	vi.stubGlobal("window", new FakeTarget());
	vi.stubGlobal("navigator", { getGamepads: () => pads });
	vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const press = (key: string, repeat = false) => doc.dispatch("keydown", { key, repeat });
const release = (key: string) => doc.dispatch("keyup", { key });

describe("InputManager — InputFrame", () => {
	it("teclado: valores digitais; direita vence quando as duas direções estão seguradas", () => {
		const input = new InputManager();
		press("W");
		press("a");
		press(" ");
		press("Shift");
		input.update();
		expect(input.frame).toEqual({
			throttle: 1,
			brake: 0,
			steer: -1,
			steerDigital: true,
			handbrake: true,
			boost: true,
		});

		press("ArrowRight");
		input.update();
		expect(input.frame.steer).toBe(1);

		for (const key of ["W", "a", " ", "Shift", "ArrowRight"]) release(key);
		input.update();
		expect(input.frame).toEqual({
			throttle: 0,
			brake: 0,
			steer: 0,
			steerDigital: false,
			handbrake: false,
			boost: false,
		});
	});

	it("gamepad: zona morta reescalada e curva no volante, limiar nos gatilhos, botões contínuos", () => {
		const pad = createPad();
		pads = [pad];
		const input = new InputManager();

		input.steerCurve = 2;
		pad.axes[0] = -0.55; // (0,55 − 0,1) / 0,9 = 0,5; ao quadrado, 0,25
		pad.buttons[7].value = 0.6;
		pad.buttons[6].value = 0.1; // abaixo do limiar
		pad.buttons[0].pressed = true;
		input.update();
		expect(input.frame.steer).toBeCloseTo(-0.25, 10);
		expect(input.frame.steerDigital).toBe(false);
		expect(input.frame.throttle).toBe(0.6);
		expect(input.frame.brake).toBe(0);
		expect(input.frame.handbrake).toBe(true);

		pad.axes[0] = 0.1;
		input.update();
		expect(input.frame.steer).toBe(0);
	});

	it("teclado sobrescreve o gamepad", () => {
		const pad = createPad();
		pads = [pad];
		const input = new InputManager();
		pad.axes[0] = -1;
		pad.buttons[7].value = 0.3;
		press("d");
		press("w");
		input.update();
		expect(input.frame.steer).toBe(1);
		expect(input.frame.throttle).toBe(1);
	});

	it("mouse: delta acumulado entre quadros e zerado a cada update", () => {
		const input = new InputManager();
		doc.dispatch("mousemove", { movementX: 3, movementY: -2 });
		doc.dispatch("mousemove", { movementX: 4, movementY: 1 });
		input.update();
		expect(input.look.deltaX).toBe(7);
		expect(input.look.deltaY).toBe(-1);
		input.update();
		expect(input.look.deltaX).toBe(0);
	});
});

describe("InputManager — analógico da câmera", () => {
	it("taxa em rad/s com zona morta radial e curva quadrática, sem mexer na direção", () => {
		const pad = createPad();
		pads = [pad];
		const input = new InputManager();

		pad.axes[2] = 0.575; // (0,575 − 0,15) / 0,85 = 0,5 → 0,5² · 3 = 0,75 rad/s
		input.update();
		expect(input.look.yawRate).toBeCloseTo(0.75, 10);
		expect(input.look.pitchRate).toBeCloseTo(0, 10);
		expect(input.frame.steer).toBe(0);

		pad.axes[2] = 0;
		pad.axes[3] = -1; // para cima no fim de curso
		input.update();
		expect(input.look.pitchRate).toBeCloseTo(3, 10);
		expect(input.look.yawRate).toBeCloseTo(0, 10);

		pad.axes[3] = 0.1;
		pad.axes[2] = 0.1; // |(0,1; 0,1)| < 0,15
		input.update();
		expect(input.look.yawRate).toBe(0);
		expect(input.look.pitchRate).toBe(0);
	});

	it("direção e câmera ao mesmo tempo, e o tempo desde o movimento zera com o analógico", () => {
		const pad = createPad();
		pads = [pad];
		const now = vi.spyOn(Date, "now").mockReturnValue(10_000);
		const input = new InputManager();
		input.update();
		now.mockReturnValue(12_000);
		input.update();
		expect(input.look.secondsSinceMove).toBeGreaterThanOrEqual(2);

		pad.axes[0] = 1;
		pad.axes[2] = -1;
		input.update();
		expect(input.frame.steer).toBe(1);
		expect(input.look.yawRate).toBeCloseTo(-3, 10);
		expect(input.look.secondsSinceMove).toBe(0);
	});

	it("volante sem mapeamento padrão não move a câmera; um controle padrão ao lado move", () => {
		const wheel = { ...createPad(), id: "wheel", mapping: "" };
		wheel.axes[2] = 1;
		pads = [wheel];
		const input = new InputManager();
		input.update();
		expect(input.look.yawRate).toBe(0);

		const pad = { ...createPad(), index: 1 };
		pad.axes[2] = 1;
		pads = [wheel, pad];
		input.update();
		expect(input.look.yawRate).toBeCloseTo(3, 10);
	});
});

describe("InputManager — ações discretas", () => {
	function record(input: InputManager): InputAction[] {
		const fired: InputAction[] = [];
		for (const action of [
			"toggleTelemetry",
			"cycleCamera",
			"selectVehicle1",
			"selectVehicle2",
			"resetVehicle",
			"shiftUp",
			"shiftDown",
		] as const) {
			input.on(action, () => fired.push(action));
		}
		return fired;
	}

	it("teclas emitem uma vez por pressionamento, sem repetição automática", () => {
		const input = new InputManager();
		const fired = record(input);
		press("c");
		press("c");
		release("c");
		press("V");
		press("F2");
		press("1");
		press("2");
		press("r");
		press("w");
		expect(fired).toEqual([
			"cycleCamera",
			"cycleCamera",
			"toggleTelemetry",
			"selectVehicle1",
			"selectVehicle2",
			"resetVehicle",
		]);
	});

	it("botões do gamepad emitem na borda de subida, durante o update", () => {
		const pad = createPad();
		pads = [pad];
		const input = new InputManager();
		const fired = record(input);
		pad.buttons[3].pressed = true;
		input.update();
		input.update();
		pad.buttons[3].pressed = false;
		input.update();
		pad.buttons[8].pressed = true;
		pad.buttons[14].pressed = true;
		input.update();
		pad.buttons[1].pressed = true;
		input.update();
		pad.buttons[2].pressed = true;
		input.update();
		expect(fired).toEqual(["cycleCamera", "resetVehicle", "selectVehicle1", "shiftUp", "shiftDown"]);
	});
});

describe("InputManager — zoom e reset da câmera", () => {
	it("roda: entalhes somados até o update, limitados a ±1 por evento, e zerados depois", () => {
		const input = new InputManager();
		doc.dispatch("wheel", { deltaY: 100, deltaMode: 0 });
		doc.dispatch("wheel", { deltaY: 40, deltaMode: 0 });
		doc.dispatch("wheel", { deltaY: -500, deltaMode: 0 });
		input.update();
		expect(input.look.zoomSteps).toBeCloseTo(0.4, 10);
		input.update();
		expect(input.look.zoomSteps).toBe(0);

		doc.dispatch("wheel", { deltaY: 3, deltaMode: 1 }); // linhas (Firefox)
		input.update();
		expect(input.look.zoomSteps).toBeCloseTo(0.99, 10);
	});

	it("clique da roda emite resetCamera; os outros botões não", () => {
		const input = new InputManager();
		const reset = vi.fn();
		input.on("resetCamera", reset);
		doc.dispatch("mousedown", { button: 0 });
		doc.dispatch("mousedown", { button: 2 });
		expect(reset).not.toHaveBeenCalled();
		doc.dispatch("mousedown", { button: 1 });
		expect(reset).toHaveBeenCalledTimes(1);
	});
});

describe("InputManager — menu e ponteiro", () => {
	const lock = (locked: boolean) => {
		doc.pointerLockElement = locked ? doc.body : null;
		doc.dispatch("pointerlockchange");
	};

	it("com o menu aberto só a pausa age, no teclado e no controle, e a tecla segurada antes não vale", () => {
		const pad = createPad();
		pads = [pad];
		const input = new InputManager();
		const pause = vi.fn();
		const camera = vi.fn();
		input.on("togglePause", pause);
		input.on("cycleCamera", camera);
		press("w");
		input.menuOpen = true;
		press("c");
		pad.buttons[3].pressed = true; // Y: câmera
		pad.buttons[9].pressed = true; // Start
		input.update();
		press("Escape");
		expect(camera).not.toHaveBeenCalled();
		expect(pause).toHaveBeenCalledTimes(2);

		input.menuOpen = false;
		input.update();
		expect(input.frame.throttle).toBe(0);
		// o botão que já estava apertado no menu não dispara ao voltar
		expect(camera).not.toHaveBeenCalled();
	});

	it("quando a tela muda, a seta segurada só volta a valer depois de solta", () => {
		const input = new InputManager();
		const commands: string[] = [];
		input.onMenuCommand = (command) => commands.push(command);
		input.menuOpen = true;
		press("ArrowUp");
		input.awaitRelease();
		press("ArrowUp", true);
		expect(commands).toEqual(["up"]);
		press("ArrowUp");
		press("ArrowUp", true);
		expect(commands).toEqual(["up", "up", "up"]);
	});

	it("setas, Q e E navegam no menu, com repetição, e não dirigem", () => {
		const input = new InputManager();
		const commands: string[] = [];
		input.onMenuCommand = (command) => commands.push(command);
		press("ArrowDown");
		expect(commands).toEqual([]);
		input.menuOpen = true;
		for (const key of ["ArrowDown", "ArrowDown", "q", "E"]) press(key);
		expect(commands).toEqual(["down", "down", "previousTab", "nextTab"]);
		input.menuOpen = false;
		input.update();
		expect(input.frame.brake).toBe(0);
	});

	it("Enter e espaço confirmam, uma vez por toque, salvo num botão com o foco", () => {
		const input = new InputManager();
		const commands: string[] = [];
		input.onMenuCommand = (command) => commands.push(command);
		input.menuOpen = true;
		const focus = doc as unknown as { activeElement: object };
		focus.activeElement = doc.body;
		press("Enter");
		doc.dispatch("keydown", { key: "Enter", repeat: true });
		press(" ");
		focus.activeElement = {};
		press("Enter");
		expect(commands).toEqual(["confirm", "confirm"]);
	});

	it("E segurado troca de aba uma vez só; a seta segurada repete", () => {
		const input = new InputManager();
		const commands: string[] = [];
		input.onMenuCommand = (command) => commands.push(command);
		input.menuOpen = true;
		for (const repeat of [false, true, true]) doc.dispatch("keydown", { key: "e", repeat });
		for (const repeat of [false, true]) doc.dispatch("keydown", { key: "ArrowLeft", repeat });
		expect(commands).toEqual(["nextTab", "left", "left"]);
	});

	it("a tecla apertada com o menu aberto continua valendo quando ele fecha", () => {
		const input = new InputManager();
		input.menuOpen = true;
		press("w");
		input.menuOpen = false;
		input.update();
		expect(input.frame.throttle).toBe(1);
	});

	it("o ponteiro preso depois de o menu abrir é solto, sem contar como pausa", () => {
		const input = new InputManager();
		input.onPointerLost = vi.fn();
		const exitPointerLock = vi.fn();
		Object.assign(doc, { exitPointerLock });
		input.menuOpen = true;
		doc.pointerLockElement = doc.body;
		doc.dispatch("pointerlockchange");
		expect(exitPointerLock).toHaveBeenCalledOnce();
		doc.pointerLockElement = null;
		doc.dispatch("pointerlockchange");
		expect(input.onPointerLost).not.toHaveBeenCalled();
	});

	it("perder o ponteiro avisa uma vez, e o Esc que o soltou não conta como tecla", () => {
		const input = new InputManager();
		const pause = vi.fn();
		input.on("togglePause", pause);
		input.onPointerLost = vi.fn();
		lock(true);
		lock(false);
		press("Escape");
		expect(input.onPointerLost).toHaveBeenCalledTimes(1);
		expect(pause).not.toHaveBeenCalled();
	});

	it("soltar o ponteiro com um clique não avisa", () => {
		const input = new InputManager();
		input.onPointerLost = vi.fn();
		Object.assign(doc, { exitPointerLock: () => lock(false) });
		lock(true);
		doc.dispatch("click");
		expect(doc.pointerLockElement).toBeNull();
		expect(input.onPointerLost).not.toHaveBeenCalled();
	});

	it("sair da janela solta as teclas; trocar as teclas vale na hora", () => {
		const input = new InputManager();
		press("w");
		(window as unknown as FakeTarget).dispatch("blur");
		input.update();
		expect(input.frame.throttle).toBe(0);

		input.setKeys({ ...DEFAULT_INPUT_BINDINGS.keys, throttle: ["i"] });
		press("i");
		input.update();
		expect(input.frame.throttle).toBe(1);
	});
});

describe("módulo de input desacoplado", () => {
	it("src/input não importa Game, Player nem CameraController", () => {
		const dir = join(__dirname, "../../src/input");
		for (const file of readdirSync(dir)) {
			const source = readFileSync(join(dir, file), "utf8");
			expect(source, file).not.toMatch(/from\s+"[^"]*(main|components\/|Player|CameraController)[^"]*"/);
		}
	});
});

describe("InputManager — dispositivo em uso", () => {
	it("troca com um botão ou com o analógico além da metade, e volta com uma tecla ou com o mouse de verdade", () => {
		const pad = createPad();
		pads = [pad];
		const input = new InputManager();
		const device = () => input.device.getState().device;
		pad.axes[0] = 0.3; // folga
		input.update();
		expect(device()).toBe("keys");
		pad.axes[0] = 0.9;
		input.update();
		expect(device()).toBe("pad");
		pad.axes[0] = 0;
		doc.dispatch("mousemove", { movementX: 5, movementY: 3 });
		expect(device()).toBe("pad");
		doc.dispatch("mousemove", { movementX: 60, movementY: 0 });
		expect(device()).toBe("keys");
		pad.buttons[2].pressed = true;
		input.update();
		press("w");
		expect(device()).toBe("keys");
		doc.dispatch("pointerdown", { pointerType: "touch" });
		expect(device()).toBe("touch");
	});

	it("avisa quando o controle chega e quando some", () => {
		const input = new InputManager();
		const seen: (string | null)[] = [];
		input.device.subscribe(({ padId }) => seen.push(padId));
		input.update();
		pads = [createPad()];
		input.update();
		input.update();
		pads = [null];
		input.update();
		expect(seen).toEqual(["pad", null]);
	});

	it("enquanto o jogador escolhe um botão, ele não dirige nem navega", () => {
		const pad = createPad();
		pads = [pad];
		const input = new InputManager();
		const pause = vi.fn();
		input.on("togglePause", pause);
		input.menuOpen = true;
		input.onMenuCommand = vi.fn();
		const chosen: number[] = [];
		input.capturePadButton((button) => chosen.push(button));
		pad.buttons[9].pressed = true;
		pad.buttons[0].pressed = true;
		input.update();
		expect(chosen).toEqual([0, 9]);
		input.capturePadButton(null);
		input.update(); // ainda apertados
		expect(pause).not.toHaveBeenCalled();
		expect(input.onMenuCommand).not.toHaveBeenCalled();
	});

	it("botões trocados valem na hora, inclusive acelerar num botão simples", () => {
		const pad = createPad();
		pads = [pad];
		const input = new InputManager();
		const camera = vi.fn();
		input.on("cycleCamera", camera);
		input.setPadButtons({ throttle: 0, cycleCamera: 5 });
		pad.buttons[0] = { pressed: true, value: 1 };
		pad.buttons[5] = { pressed: true, value: 1 };
		input.update();
		expect(input.frame.throttle).toBe(1);
		expect(input.frame.handbrake).toBe(false);
		expect(camera).toHaveBeenCalledTimes(1);
	});

	it("se outro controle assume no lugar do que sumiu, quem ouve sabe das duas coisas", () => {
		pads = [createPad(), createPad({ index: 1 })]; // o mesmo nome
		const input = new InputManager();
		input.update();
		const seen: (string | null)[] = [];
		input.device.subscribe(({ padId }) => seen.push(padId));
		pads = [null, pads[1]];
		input.update();
		expect(seen).toEqual([null, "pad"]);
	});

	it("com a tecla segurada, só as setas valem de novo", () => {
		const input = new InputManager();
		input.menuOpen = true;
		const commands: string[] = [];
		input.onMenuCommand = (command) => commands.push(command);
		for (const key of ["t", "z", "arrowdown"]) {
			press(key);
			doc.dispatch("keydown", { key, repeat: true, preventDefault: () => {} });
		}
		expect(commands).toEqual(["action", "extra", "down", "down"]);
	});
});
