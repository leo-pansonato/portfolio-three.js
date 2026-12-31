import { describe, expect, it } from "vitest";
import { TELEMETRY_PAGES, turnPage } from "../../src/ui/telemetry/pages";
import TelemetryFeed, { TelemetrySource } from "../../src/ui/telemetry/TelemetryFeed";
import { DISC_COLORS, scaleColor } from "../../src/ui/telemetry/values";

const SOURCE = {} as TelemetrySource;

describe("páginas da telemetria", () => {
	it("dão a volta nos dois sentidos", () => {
		const first = TELEMETRY_PAGES[0].id;
		const last = TELEMETRY_PAGES[TELEMETRY_PAGES.length - 1].id;
		expect(turnPage(last, 1)).toBe(first);
		expect(turnPage(first, -1)).toBe(last);
	});
});

describe("TelemetryFeed", () => {
	it("pinta logo ao assinar, depois no ritmo de cada um, e para ao cancelar", () => {
		const feed = new TelemetryFeed();
		let slow = 0;
		let fast = 0;
		const stop = feed.subscribe(() => slow++, 0.1);
		feed.subscribe(() => fast++, 0);
		for (let i = 0; i < 9; i++) feed.update(1 / 32, SOURCE);
		expect([slow, fast]).toEqual([3, 9]);
		stop();
		feed.update(1, SOURCE);
		expect([slow, fast]).toEqual([3, 10]);
	});
});

describe("valores", () => {
	it("a cor fica nas pontas da escala fora dela e mistura no meio", () => {
		expect(scaleColor(DISC_COLORS, 20)).toBe("rgb(150 150 158)");
		expect(scaleColor(DISC_COLORS, 2000)).toBe("rgb(255 138 40)");
		expect(scaleColor(DISC_COLORS, 700)).toBe("rgb(186 36 16)");
	});
});
