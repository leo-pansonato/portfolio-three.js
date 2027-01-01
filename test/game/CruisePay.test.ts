import { describe, expect, it } from "vitest";
import CruisePay, { CRUISE_PAY } from "../../src/game/economy/CruisePay";

const DT = 1 / 60;

/** Anda por `seconds` a `speed` (m/s), a partir de `from` (m) */
function drive(pay: CruisePay, seconds: number, speed: number, from = 0): number {
	let credits = 0;
	for (let i = 1; i <= Math.round(seconds / DT); i++) credits += pay.step(DT, from + i * DT * speed, speed);
	return credits;
}

describe("créditos do passeio", () => {
	it("paga por minuto, em qualquer ritmo acima de 30 km/h", () => {
		for (const speed of [10, 25, 80]) expect(drive(new CruisePay(), 180.5, speed)).toBe(3 * CRUISE_PAY);
	});

	it("devagar, parado ou voltando não rende", () => {
		expect(drive(new CruisePay(), 300, 8)).toBe(0);
		expect(drive(new CruisePay(), 300, 0)).toBe(0);
		expect(drive(new CruisePay(), 300, -20, 9000)).toBe(0);
	});

	it("repetir um trecho não rende; outra via começa do zero e aproveita o minuto em andamento", () => {
		const pay = new CruisePay();
		expect(drive(pay, 50, 20)).toBe(0);
		expect(drive(pay, 49, 20)).toBe(0);
		pay.restart();
		expect(drive(pay, 11, 20)).toBe(CRUISE_PAY);
	});

	it("aparecer adiante não paga o caminho que não foi dirigido", () => {
		const pay = new CruisePay();
		expect(pay.step(DT, 50_000, 30)).toBe(0);
	});
});
