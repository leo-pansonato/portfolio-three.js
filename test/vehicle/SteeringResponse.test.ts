import { describe, expect, it } from "vitest";
import { VEHICLE_DEFINITIONS } from "../../src/data/vehicles";
import type { SteerSource } from "../../src/input/InputFrame";
import SteeringResponse from "../../src/vehicle/SteeringResponse";
import { magicFormula } from "../../src/vehicle/Tire";

const DT = 1 / 60; // s
const FAST = 200 / 3.6; // m/s

describe.each(Object.entries(VEHICLE_DEFINITIONS))("SteeringResponse — %s", (_id, definition) => {
	const { maxSteerVal } = definition.configs;
	const angle = (command: number, speed: number, travel = 0, toLock = false) =>
		new SteeringResponse(definition).angle(command, speed, travel, toLock);

	/** Passos até o comando chegar a `share` */
	function stepsTo(share: number, source: SteerSource, speed: number, factor = 1): number {
		const response = new SteeringResponse(definition);
		response.speed = factor;
		let steps = 1;
		while (response.filter(1, source, speed, DT) < share - 1e-9) steps++;
		return steps;
	}

	it("o mesmo comando pede menos ângulo quanto mais rápido, simétrico e sem passar do batente", () => {
		for (const command of [0.1, 0.5, 1]) {
			const angles = [10, 40, 80, 120, 200, 280].map((kmh) => angle(command, kmh / 3.6));
			for (let i = 1; i < angles.length; i++) expect(angles[i]).toBeLessThanOrEqual(angles[i - 1]);
			expect(angles[0]).toBeCloseTo(command * maxSteerVal, 10);
			expect(angle(-command, FAST)).toBe(-angle(command, FAST));
		}
		expect(angle(0, FAST)).toBe(0);
		// de ré não há suavização nem limite
		expect(angle(1, -5)).toBe(maxSteerVal);
	});

	it("cresce com o comando, sem degraus", () => {
		let previous = 0;
		for (let command = 0.01; command <= 1; command += 0.01) {
			const now = angle(command, FAST);
			expect(now).toBeGreaterThan(previous);
			expect(now - previous).toBeLessThan(0.02);
			previous = now;
		}
	});

	it("atravessado, contraesterçar tudo dá quase toda a força do pneu além da direção do carro", () => {
		expect(magicFormula(definition.tire.lateral, angle(1, 25, 0.3) - 0.3)).toBeCloseTo(0.98, 3);
		expect(angle(1, 25, -0.3)).toBe(angle(1, 25));
	});

	it("sem a ajuda, o fim do curso vai ao batente e o começo continua dosável", () => {
		expect(angle(1, FAST, 0, true)).toBeCloseTo(maxSteerVal, 10);
		expect(angle(0.2, FAST, 0, true)).toBeLessThan(0.2 * 0.2 * maxSteerVal);
	});

	it("em velocidade, a tecla já começa virando e chega ao fim antes do analógico; manobrando, tudo é na hora", () => {
		expect(stepsTo(0.3, "keys", FAST)).toBe(1);
		expect(stepsTo(1, "keys", FAST)).toBe(9);
		expect(stepsTo(1, "stick", FAST)).toBe(12);
		expect(stepsTo(1, "touch", FAST)).toBe(5);
		expect(stepsTo(1, "stick", FAST, 2)).toBe(6);
		for (const source of ["keys", "stick", "touch"] as const) expect(stepsTo(1, source, 5)).toBe(1);
	});

	it("trocar de tecla já vira para o outro lado no mesmo passo", () => {
		const response = new SteeringResponse(definition);
		for (let i = 0; i < 30; i++) response.filter(1, "keys", FAST, DT);
		expect(response.filter(-1, "keys", FAST, DT)).toBeLessThan(-0.3);
		// o analógico passa pelo centro aos poucos
		for (let i = 0; i < 30; i++) response.filter(1, "stick", FAST, DT);
		expect(response.filter(-1, "stick", FAST, DT)).toBeGreaterThan(0.9);
	});

	it("soltar volta ao centro aos poucos, sem passar dele", () => {
		const response = new SteeringResponse(definition);
		for (let i = 0; i < 30; i++) response.filter(1, "keys", FAST, DT);
		let steps = 1;
		while (response.filter(0, "keys", FAST, DT) > 0) steps++;
		expect(steps).toBe(12);
	});
});
