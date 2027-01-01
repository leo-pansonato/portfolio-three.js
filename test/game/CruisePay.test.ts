import { describe, expect, it } from "vitest";
import CruisePay, { CRUISE_PAY } from "../../src/game/economy/CruisePay";

const DT = 1 / 60;

/** Anda por `seconds` a `speed` (m/s), a partir de `from` (m) */
function drive(pay: CruisePay, seconds: number, speed: number, from = 0, offset = 2): number {
	let credits = 0;
	for (let i = 1; i <= Math.round(seconds / DT); i++)
		credits += pay.step(DT, { along: from + i * DT * speed, offset }, speed);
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

	it("longe da via não rende nem gasta o trecho à frente", () => {
		const pay = new CruisePay();
		expect(drive(pay, 120, 20, 5000, -200)).toBe(0);
		expect(drive(pay, 60.1, 20)).toBe(CRUISE_PAY);
	});

	it("aparecer adiante não paga o caminho que não foi dirigido", () => {
		const pay = new CruisePay();
		expect(pay.step(DT, { along: 50_000, offset: 0 }, 30)).toBe(0);
	});
});
