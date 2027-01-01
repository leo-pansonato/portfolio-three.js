import { describe, expect, it } from "vitest";
import HudPresence, { DrivingSignals } from "../../src/ui/HudPresence";

const CRUISE: DrivingSignals = {
	longitudinalG: 0.1,
	lateralG: 0.2,
	revs: 0.4,
	manual: false,
	gear: 3,
	assisting: false,
};
const DT = 1 / 60;

/** Segundos de passeio até o painel se recolher */
function timeToCalm(presence: HudPresence, signals = CRUISE): number {
	for (let frame = 1; frame < 1200; frame++) if (presence.update(signals, DT)) return frame * DT;
	return Infinity;
}

describe("painel no passeio", () => {
	it("recolhe-se depois de 4 s tranquilos e volta no mesmo quadro de uma tocada forte", () => {
		const presence = new HudPresence();
		expect(timeToCalm(presence)).toBeCloseTo(4, 1);
		const strong: Partial<DrivingSignals>[] = [
			{ longitudinalG: 0.5 },
			{ longitudinalG: -0.6 },
			{ lateralG: -0.7 },
			{ revs: 0.95 },
			{ assisting: true },
			{ manual: true, gear: 4 },
		];
		for (const change of strong) {
			expect(presence.update({ ...CRUISE, ...change }, DT), JSON.stringify(change)).toBe(false);
			expect(timeToCalm(presence)).toBeCloseTo(4, 1);
		}
	});

	it("no automático, trocar de marcha sozinho não interrompe o passeio", () => {
		const presence = new HudPresence();
		timeToCalm(presence);
		expect(presence.update({ ...CRUISE, gear: 5 }, DT)).toBe(true);
	});
});
