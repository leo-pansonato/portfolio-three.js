import { describe, expect, it } from "vitest";
import {
	decimal,
	formatLength,
	formatPressure,
	formatQuantity,
	IMPERIAL_UNITS,
	METRIC_UNITS,
} from "../../src/settings/units";

/** Os textos usam espaço que não quebra a linha */
const plain = (text: string) => {
	expect(text).not.toContain(" ");
	return text.replaceAll("\u00a0", " ");
};

describe("unidades de medida", () => {
	it("número usa vírgula, e o que arredonda para zero não fica negativo", () => {
		expect(decimal(1.256, 2)).toBe("1,26");
		expect(decimal(-3.14, 1)).toBe("−3,1");
		expect(decimal(-0.04, 1)).toBe("0,0");
	});

	it("convertem do SI para o sistema escolhido", () => {
		const both = (kind: Parameters<typeof formatQuantity>[0], value: number) =>
			[METRIC_UNITS, IMPERIAL_UNITS].map((units) => plain(formatQuantity(kind, value, units)));
		expect(both("speed", 26.8224)).toEqual(["97 km/h", "60 mph"]);
		expect(both("temperature", 100)).toEqual(["100 °C", "212 °F"]);
		expect(both("power", 317000)).toEqual(["431 cv", "425 hp"]);
		expect(both("torque", 550)).toEqual(["56,1 kgfm", "406 lb·ft"]);
		expect(both("weight", 1000)).toEqual(["1000 kg", "2205 lb"]);
	});

	it("a distância acompanha a unidade de velocidade", () => {
		expect(plain(formatLength("road", 1609.344, METRIC_UNITS))).toBe("1,6 km");
		expect(plain(formatLength("road", 1609.344, IMPERIAL_UNITS))).toBe("1,0 mi");
		expect(plain(formatLength("travel", 0.0508, IMPERIAL_UNITS))).toBe("2,0 pol");
		expect(plain(formatPressure(2.2, METRIC_UNITS))).toBe("2,2 bar");
		expect(plain(formatPressure(2.2, IMPERIAL_UNITS))).toBe("31,9 psi");
	});
});
