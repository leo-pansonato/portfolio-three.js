import { afterEach, describe, expect, it, vi } from "vitest";
import TiltSensor, { wheelAngle } from "../../src/input/TiltSensor";
import TouchDriving, { DRAG_TRAVEL, WHEEL_TRAVEL } from "../../src/input/TouchDriving";

describe("TouchDriving", () => {
	it("dois dedos: um vira e o outro acelera, sem um atrapalhar o outro", () => {
		const touch = new TouchDriving();
		touch.down(1, "steer", 200, 300);
		touch.down(2, "throttle", 800, 300);
		touch.move(1, 200 + DRAG_TRAVEL / 2, 310);
		expect(touch.throttle).toBe(1);
		expect(touch.steer).toBeGreaterThan(0.3);
		expect(touch.steer).toBeLessThan(0.5);
		touch.up(2);
		expect(touch.throttle).toBe(0);
		expect(touch.steer).toBeGreaterThan(0.3);
		touch.up(1);
		expect(touch.steer).toBe(0);
	});

	it("passado o fim do curso, voltar o dedo responde na hora", () => {
		const touch = new TouchDriving();
		touch.down(1, "steer", 200, 300);
		touch.move(1, 500, 300);
		expect(touch.steer).toBe(1);
		touch.move(1, 500 - DRAG_TRAVEL, 300);
		expect(touch.steer).toBe(0);
		touch.move(1, 500 - 2 * DRAG_TRAVEL, 300);
		expect(touch.steer).toBe(-1);
	});

	it("o dedo desliza do acelerador para o freio, mas não do volante para um pedal", () => {
		const touch = new TouchDriving();
		touch.down(1, "throttle", 800, 300);
		touch.move(1, 700, 300, "brake");
		expect([touch.throttle, touch.brake]).toEqual([0, 1]);
		touch.move(1, 650, 300); // fora dos dois: continua no último
		expect(touch.brake).toBe(1);
		touch.down(2, "steer", 200, 300);
		touch.move(2, 260, 300, "throttle");
		expect(touch.throttle).toBe(0);
	});

	it("o impulso acelera junto, e soltar tudo zera os comandos", () => {
		const touch = new TouchDriving();
		touch.down(1, "boost", 800, 200);
		expect([touch.throttle, touch.isHeld("boost")]).toEqual([1, true]);
		touch.move(1, 800, 300, "throttle");
		expect([touch.throttle, touch.isHeld("boost")]).toEqual([1, false]);
		touch.reset();
		touch.up(1); // o navegador ainda avisa do dedo que já saiu
		expect([touch.throttle, touch.isHeld("throttle")]).toEqual([0, false]);
	});

	it("volante: gira em volta do centro, também passando por cima do lado esquerdo", () => {
		const touch = new TouchDriving();
		touch.scheme = "volante";
		touch.wheelX = touch.wheelY = 100;
		touch.down(1, "steer", 40, 101);
		touch.move(1, 40, 99);
		expect(touch.travel).toBeGreaterThan(0);
		expect(touch.travel).toBeLessThan(0.05);
		touch.up(1);
		touch.down(1, "steer", 100, 40);
		touch.move(1, 100 + 60 * Math.SQRT1_2, 100 - 60 * Math.SQRT1_2); // um oitavo de volta para a direita
		expect(touch.travel).toBeCloseTo(Math.PI / 4 / WHEEL_TRAVEL, 10);
	});

	it("setas valem como teclas", () => {
		const touch = new TouchDriving();
		touch.scheme = "setas";
		touch.down(1, "left", 50, 300);
		expect(touch.steer).toBe(-1);
		touch.down(2, "right", 150, 300);
		expect(touch.steer).toBe(0);
		touch.up(2);
		touch.move(1, 150, 300, "right");
		expect(touch.steer).toBe(1);
	});

	it("acelerar sozinho espera o primeiro toque num controle, e o freio manda mais", () => {
		const touch = new TouchDriving();
		touch.autoThrottle = true;
		touch.down(1, "look", 400, 100);
		expect(touch.throttle).toBe(0);
		touch.down(2, "steer", 200, 300);
		touch.up(2);
		expect(touch.throttle).toBe(1);
		touch.down(3, "brake", 700, 300);
		expect([touch.throttle, touch.brake]).toEqual([0, 1]);
		touch.reset();
		expect([touch.throttle, touch.brake]).toEqual([0, 0]);
	});

	it("arrastar na pista move a câmera", () => {
		const touch = new TouchDriving();
		touch.down(1, "look", 400, 100);
		touch.move(1, 410, 95);
		touch.move(1, 430, 90);
		expect([touch.lookX, touch.lookY]).toEqual([30, -10]);
		expect(touch.steer).toBe(0);
	});
});

describe("inclinar", () => {
	const DEGREES = Math.PI / 180;

	it("deitado de lado, com a tela de frente: girar como um volante dá o próprio ângulo", () => {
		// paisagem com o alto do aparelho à esquerda; girar 20° à direita levanta esse alto
		expect(wheelAngle(20, -90, 90)).toBeCloseTo(20 * DEGREES, 6);
		expect(wheelAngle(-20, -90, 90)).toBeCloseTo(-20 * DEGREES, 6);
		// no outro sentido da paisagem, o mesmo gesto
		expect(wheelAngle(-20, 90, 270)).toBeCloseTo(20 * DEGREES, 6);
		// em pé, retrato
		expect(wheelAngle(90, 0, 0)).toBeCloseTo(0, 6);
	});

	it("meio deitado no colo, o mesmo giro ainda vale quase o mesmo", () => {
		// tela a 45°: o alto aponta metade para cima da tela, metade para fora dela
		expect(wheelAngle(0, -45, 90)).toBeCloseTo(0, 6);
		const turned = wheelAngle(Math.asin(Math.sin(20 * DEGREES) * Math.SQRT1_2) / DEGREES, -44, 90);
		expect(turned / DEGREES).toBeGreaterThan(17);
		expect(turned / DEGREES).toBeLessThan(23);
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	function setup(requestPermission?: () => Promise<string>) {
		vi.useFakeTimers();
		const listeners = new Map<string, (event: unknown) => void>();
		vi.stubGlobal("window", {
			addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener),
			removeEventListener: (type: string) => listeners.delete(type),
			setTimeout: (run: () => void, ms: number) => setTimeout(run, ms),
			clearTimeout: (timer: number) => clearTimeout(timer),
		});
		vi.stubGlobal("screen", { orientation: { angle: 90 } });
		vi.stubGlobal("DeviceOrientationEvent", { requestPermission });
		const onFail = vi.fn();
		return { sensor: new TiltSensor(), listeners, onFail };
	}

	it("centralizar faz da posição atual o volante reto", async () => {
		const { sensor, listeners, onFail } = setup();
		await sensor.start(onFail);
		listeners.get("deviceorientation")!({ beta: 10, gamma: -90 });
		expect(sensor.travel).toBeGreaterThan(0.3);
		sensor.recenter();
		expect(sensor.travel).toBe(0);
		vi.advanceTimersByTime(2000);
		expect(onFail).not.toHaveBeenCalled();
	});

	it("negado ou sem sensor, avisa uma vez e para de ouvir", async () => {
		const denied = setup(() => Promise.resolve("denied"));
		await denied.sensor.start(denied.onFail);
		expect(denied.onFail).toHaveBeenCalledTimes(1);
		expect(denied.listeners.size).toBe(0);

		const missing = setup(() => Promise.resolve("granted"));
		await missing.sensor.start(missing.onFail);
		vi.advanceTimersByTime(2000);
		expect(missing.onFail).toHaveBeenCalledTimes(1);
		expect(missing.listeners.size).toBe(0);
	});
});
