import { describe, expect, it } from "vitest";
import ScoreRun from "../../src/game/scoring/ScoreRun";
import {
	formatClock,
	formatMultiplier,
	formatPoints,
	recordProgress,
	summarize,
	viewScore,
} from "../../src/ui/score/scoreView";

const best = [90_000, 20_000].map((points) => ({ points, vehicleId: "bmw_f82", index: 560 }));

function running(points: number): ScoreRun {
	const run = new ScoreRun();
	run.step(1 / 60, { along: 0, offset: 0, speed: 40, halfWidth: 1, halfLength: 2 }, 7.5);
	run.points = points;
	return run;
}

describe("placar da corrida", () => {
	it("só gera um estado novo quando algo discreto muda", () => {
		const run = running(1000);
		const first = viewScore(null, run, best);
		run.points = 1500;
		expect(viewScore(first, run, best)).toBe(first);
		run.points = 20_001;
		expect(viewScore(first, run, best)).toMatchObject({ rank: 1 });
		run.hit(1);
		expect(viewScore(first, run, best)).toMatchObject({ lightHits: 3 });
	});

	it("a barra enche até o recorde do carro e fica vazia sem um", () => {
		expect([0, 250, 1000, 5000].map((points) => recordProgress(points, 1000))).toEqual([0, 0.25, 1, 1]);
		expect(recordProgress(500, 0)).toBe(0);
	});

	it("fora de corrida não há placar", () => {
		expect(viewScore(null, new ScoreRun(), best)).toBeNull();
	});

	it("o resultado diz os créditos e se é recorde", () => {
		const result = { mode: "livre", points: 90_001, passes: 3, bestCombo: 2, distance: 900, end: "vidas" } as const;
		expect(summarize(result, best, 560, 0)).toMatchObject({ credits: 90, record: true, index: 560 });
		expect(summarize(result, best, 560, 1500)).toMatchObject({ credits: 1590, prize: 1500 });
		expect(summarize({ ...result, points: 90_000 }, best, 560, 0).record).toBe(false);
	});

	it("números em português, como na barra e nas colunas", () => {
		expect(formatPoints(36_033_900.9)).toBe("36.033.900");
		expect([formatMultiplier(1), formatMultiplier(9.94), formatMultiplier(9.96), formatMultiplier(95.2)]).toEqual([
			"1,0X",
			"9,9X",
			"10X",
			"95X",
		]);
		expect([formatClock(4.2), formatClock(0), formatClock(600)]).toEqual(["00:05", "00:00", "10:00"]);
	});
});
