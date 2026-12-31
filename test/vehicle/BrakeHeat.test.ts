import { describe, expect, it } from "vitest";
import BrakeHeat from "../../src/vehicle/BrakeHeat";

const DT = 1 / 60;

describe("calor do freio", () => {
	it("a energia da frenagem vira temperatura do disco", () => {
		const disc = new BrakeHeat(5000, 500);
		for (let i = 0; i < 60; i++) disc.step(250_000, 0, DT);
		expect(disc.temperature).toBeGreaterThan(74);
		expect(disc.temperature).toBeLessThan(75);
	});

	it("esfria mais rápido andando e nunca abaixo do ar", () => {
		const temperatureAfterMinute = (speed: number) => {
			const disc = new BrakeHeat(5000, 500);
			disc.step(5000 * 400 * 60, 0, DT);
			for (let i = 0; i < 3600; i++) disc.step(0, speed, DT);
			return disc.temperature;
		};
		expect(temperatureAfterMinute(40)).toBeLessThan(temperatureAfterMinute(0) - 50);
		expect(temperatureAfterMinute(400)).toBeGreaterThan(25);
	});

	it("freia por inteiro até a temperatura de início e nunca some de todo", () => {
		const forceAt = (temperature: number) => {
			const disc = new BrakeHeat(1, 500);
			disc.temperature = temperature;
			return disc.force;
		};
		expect(forceAt(500)).toBe(1);
		expect(forceAt(650)).toBeCloseTo(0.75, 10);
		expect(forceAt(3000)).toBeCloseTo(0.5, 10);
	});
});
