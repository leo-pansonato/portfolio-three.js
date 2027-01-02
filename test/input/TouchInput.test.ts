import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import InputManager from "../../src/input/InputManager";

let windowTarget: EventTarget;
let input: InputManager;

beforeEach(() => {
	windowTarget = new EventTarget();
	vi.stubGlobal("document", Object.assign(new EventTarget(), { body: {}, pointerLockElement: null }));
	vi.stubGlobal("window", windowTarget);
	vi.stubGlobal("navigator", { getGamepads: () => [] });
	vi.spyOn(console, "log").mockImplementation(() => {});
	input = new InputManager(undefined, "touch");
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("InputManager — toque", () => {
	it("os dedos viram os mesmos comandos do teclado e do controle", () => {
		input.touch.scheme = "setas";
		input.touch.down(1, "right", 0, 0);
		input.touch.down(2, "boost", 0, 0);
		input.update();
		expect(input.frame).toEqual({
			throttle: 1,
			brake: 0,
			steer: 1,
			steerDigital: true,
			handbrake: false,
			boost: true,
		});
		input.touch.up(1);
		input.touch.move(2, 0, 0, "handbrake");
		input.update();
		expect(input.frame).toMatchObject({
			throttle: 0,
			steer: 0,
			handbrake: true,
			boost: false,
		});
	});

	it("com outro dispositivo em uso, a aceleração automática do toque não anda com o carro", () => {
		input.touch.autoThrottle = true;
		input.touch.down(1, "steer", 0, 0);
		input.update();
		expect(input.frame.throttle).toBe(1);
		input.device.use("keys");
		input.update();
		expect(input.frame.throttle).toBe(0);
	});

	it("o dedo na pista move a câmera uma vez por quadro", () => {
		input.touch.down(1, "look", 100, 100);
		input.touch.move(1, 110, 95);
		input.update();
		const { deltaX, deltaY, dragging, returning } = input.look;
		expect([deltaX > 0, deltaY < 0, dragging, returning]).toEqual([true, true, true, true]);
		input.update();
		expect([input.look.deltaX, input.look.deltaY]).toEqual([0, 0]);
	});

	it.each([
		["o menu abre", () => (input.menuOpen = true)],
		["a janela perde o foco", () => windowTarget.dispatchEvent(new Event("blur"))],
	])("solta os pedais quando %s", (_name, act) => {
		input.touch.down(1, "throttle", 0, 0);
		act();
		input.menuOpen = false;
		input.update();
		expect(input.frame.throttle).toBe(0);
	});
});
