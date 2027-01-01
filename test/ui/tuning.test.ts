import { describe, expect, it } from "vitest";
import { VEHICLE_DEFINITIONS } from "../../src/data/vehicles";
import { PART_KINDS, uniformParts } from "../../src/data/vehicles/parts";
import { STOCK_TUNING, TUNING_KINDS, tuningRange } from "../../src/data/vehicles/tuning";
import { buildVehicle } from "../../src/game/garage/buildVehicle";
import { METRIC_UNITS } from "../../src/settings/units";
import { CATEGORIES } from "../../src/ui/garage/tuning/partTexts";
import { TUNE_SECTIONS, tunedValue } from "../../src/ui/garage/tuning/tuneSections";

describe("tela de tunagem", () => {
	it("mostra cada peça e cada ajuste uma vez", () => {
		expect(CATEGORIES.flatMap(({ parts }) => parts).sort()).toEqual([...PART_KINDS].sort());
		const shown = TUNE_SECTIONS.flatMap(({ groups }) => groups.flatMap(({ rows }) => rows.map(([kind]) => kind)));
		expect(shown.sort()).toEqual([...TUNING_KINDS].sort());
	});

	it.each(Object.keys(VEHICLE_DEFINITIONS))("todo ajuste que o carro tem muda o valor mostrado (%s)", (id) => {
		const stock = VEHICLE_DEFINITIONS[id];
		const parts = uniformParts(3);
		const text = (kind: (typeof TUNING_KINDS)[number], value: number) =>
			tunedValue(kind, buildVehicle(stock, { parts, tuning: { ...STOCK_TUNING, [kind]: value } }), METRIC_UNITS);
		for (const kind of TUNING_KINDS) {
			const range = tuningRange(kind, stock);
			if (!range) continue;
			const texts = [range[0], range[1]].map((value) => text(kind, value));
			expect(texts.join(), kind).not.toMatch(/NaN|undefined|Infinity/);
			expect(texts[0], kind).not.toBe(texts[1]);
		}
	});
});
