import { describe, expect, it, vi } from "vitest";
import DrivingFeel, { DrivingSignals } from "../../src/haptics/drivingFeel";
import Rumble from "../../src/haptics/Rumble";
import { createVehicleTelemetry, createWheelTelemetry } from "../../src/vehicle/VehicleTelemetry";

function createSignals(speed = 30) {
	const telemetry = createVehicleTelemetry();
	telemetry.speed = speed;
	telemetry.gear = 2;
	telemetry.wheels = Array.from({ length: 4 }, () => ({ ...createWheelTelemetry(0.3), inContact: true }));
	return {
		telemetry,
		impact: 0,
		absActive: false as boolean,
		tractionActive: false as boolean,
	} satisfies DrivingSignals;
}

describe("DrivingFeel", () => {
	it("rodando liso, nada vibra; parado, nem em piso áspero", () => {
		const feel = new DrivingFeel();
		expect(feel.update(0.016, createSignals())).toEqual({ strong: 0, weak: 0, left: 0, right: 0 });
		const stopped = createSignals(0);
		for (const wheel of stopped.telemetry.wheels) wheel.surfaceRoughness = 1;
		expect(feel.update(0.016, stopped).strong).toBe(0);
	});

	it("a batida é a mais forte e passa logo", () => {
		const feel = new DrivingFeel();
		const signals = createSignals();
		signals.impact = 1;
		expect(feel.update(0.016, signals).strong).toBe(1);
		signals.impact = 0;
		expect(feel.update(0.1, signals).strong).toBeGreaterThan(0.3);
		for (let i = 0; i < 4; i++) feel.update(0.1, signals);
		expect(feel.feel.strong).toBe(0);
	});

	it("ABS no gatilho do freio, patinação no do acelerador, troca de marcha no corpo", () => {
		const feel = new DrivingFeel();
		const signals = createSignals();
		feel.update(0.016, signals);
		signals.absActive = true;
		expect(feel.update(0.016, signals)).toMatchObject({ strong: 0, left: 0.55, right: 0 });
		signals.absActive = false;
		Object.assign(signals.telemetry.wheels[2], { slipRatio: 0.5, normalizedSlip: 4 });
		expect(feel.update(0.016, signals).right).toBe(0.5);
		signals.telemetry.wheels[2].normalizedSlip = 0;
		signals.telemetry.gear = 3;
		expect(feel.update(0.016, signals).weak).toBe(0.35);
		feel.update(0.1, signals);
		expect(feel.update(0.016, signals).weak).toBe(0);
	});
});

describe("Rumble", () => {
	const createActuator = (effects?: string[]) => ({
		effects,
		playEffect: vi.fn(() => Promise.resolve("complete")),
		reset: vi.fn(() => Promise.resolve("complete")),
	});
	const pad = (vibrationActuator: unknown) => ({ vibrationActuator }) as unknown as Gamepad;
	const braking = { strong: 0, weak: 0, left: 1, right: 0 };

	it("sem motores nos gatilhos, o corpo do controle diz o mesmo", () => {
		const actuator = createActuator();
		new Rumble().update(pad(actuator), braking, 0);
		expect(actuator.playEffect).toHaveBeenCalledWith("dual-rumble", {
			duration: 130,
			strongMagnitude: 0.5,
			weakMagnitude: 0.6,
		});
	});

	it("com eles, usa os gatilhos, renova no ritmo certo e para quando acaba", () => {
		const actuator = createActuator(["dual-rumble", "trigger-rumble"]);
		const rumble = new Rumble();
		rumble.strength = 0.5;
		for (let now = 0; now < 160; now += 16) rumble.update(pad(actuator), braking, now);
		expect(actuator.playEffect).toHaveBeenCalledTimes(2);
		expect(actuator.playEffect).toHaveBeenLastCalledWith(
			"trigger-rumble",
			expect.objectContaining({ leftTrigger: 0.5, strongMagnitude: 0 }),
		);
		rumble.update(pad(actuator), { strong: 0, weak: 0, left: 0, right: 0 }, 400);
		rumble.update(pad(actuator), { strong: 0, weak: 0, left: 0, right: 0 }, 500);
		expect(actuator.reset).toHaveBeenCalledTimes(1);
	});

	it("desligada pelo jogador ou sem suporte, não faz nada", () => {
		const actuator = createActuator();
		const rumble = new Rumble();
		rumble.strength = 0;
		rumble.update(pad(actuator), braking, 0);
		rumble.update(pad(undefined), braking, 0);
		rumble.update(null, braking, 0);
		expect(actuator.playEffect).not.toHaveBeenCalled();
	});
});
