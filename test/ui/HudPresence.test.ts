import { describe, expect, it } from "vitest";
import HudPresence from "../../src/ui/HudPresence";

const DT = 1 / 60;
const KMH = 1 / 3.6;

/** Estado do painel depois de alguns segundos no mesmo ritmo */
function after(presence: HudPresence, seconds: number, kmh: number, throttle: number): boolean {
	let calm = false;
	for (let frame = 0; frame < Math.round(seconds * 60); frame++) calm = presence.update(kmh * KMH, throttle, DT);
	return calm;
}

describe("painel no passeio", () => {
	it("recolhe-se depois de 4 s até 90 km/h e com até 70% de acelerador", () => {
		const presence = new HudPresence();
		expect(after(presence, 3.8, 89, 0.69)).toBe(false);
		expect(after(presence, 0.4, 89, 0.69)).toBe(true);
	});

	it("aparece inteiro acima de 90 km/h, com qualquer acelerador", () => {
		const presence = new HudPresence();
		after(presence, 5, 60, 0);
		expect(after(presence, DT, 91, 0)).toBe(false);
	});

	it("aparece ao segurar mais de 70% do acelerador; um toque na tecla não basta", () => {
		const presence = new HudPresence();
		after(presence, 5, 60, 0);
		expect(after(presence, 0.4, 60, 1)).toBe(true);
		expect(after(presence, 0.2, 60, 0)).toBe(true);
		expect(after(presence, 0.4, 60, 1)).toBe(true);
		expect(after(presence, 0.2, 60, 1)).toBe(false);
	});
});
