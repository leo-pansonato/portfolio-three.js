import { describe, expect, it } from "vitest";
import Telltales, { describeAssists, LAMPS_IDLE, TelltaleInput } from "../../src/ui/telltales";
import { createAssistSettings } from "../../src/vehicle/assists/DriverAssists";

const DT = 1 / 60;

function inputOf(change: Partial<TelltaleInput> = {}): TelltaleInput {
	return {
		settings: createAssistSettings(),
		stabilityActing: false,
		tractionActing: false,
		absActing: false,
		...change,
	};
}

describe("luzes do mostrador", () => {
	it("tudo ligado e sem agir: todas em espera, e o estado não troca de objeto", () => {
		const telltales = new Telltales();
		expect(telltales.update(inputOf(), DT)).toBe(LAMPS_IDLE);
		expect(telltales.update(inputOf(), DT)).toBe(LAMPS_IDLE);
	});

	it.each([
		["stability", "stabilityActing"],
		["traction", "tractionActing"],
		["abs", "absActing"],
	] as const)("%s pisca enquanto age e por um instante depois, sem acender as outras", (lamp, acting) => {
		const telltales = new Telltales();
		expect(telltales.update(inputOf({ [acting]: true }), DT)).toEqual({ ...LAMPS_IDLE, [lamp]: "blink" });
		expect(telltales.update(inputOf(), 0.3)[lamp]).toBe("blink");
		expect(telltales.update(inputOf(), 0.4)[lamp]).toBe("idle");
	});

	it("modo esportivo fica aceso com o próprio símbolo e pisca se agir; desligado fica fixo", () => {
		const telltales = new Telltales();
		const sport = { ...createAssistSettings(), stability: "sport" as const };
		expect(telltales.update(inputOf({ settings: sport }), DT)).toMatchObject({
			stability: "on",
			stabilityMode: "sport",
		});
		expect(telltales.update(inputOf({ settings: sport, stabilityActing: true }), DT).stability).toBe("blink");
		const off = { ...createAssistSettings(), stability: "off" as const };
		expect(new Telltales().update(inputOf({ settings: off }), DT)).toMatchObject({
			stability: "on",
			stabilityMode: "off",
		});
	});

	it("ABS e tração acendem desligados", () => {
		const settings = { ...createAssistSettings(), abs: false, traction: false };
		expect(new Telltales().update(inputOf({ settings }), DT)).toEqual({
			...LAMPS_IDLE,
			abs: "on",
			absOff: true,
			traction: "on",
			tractionOff: true,
		});
	});

	it("na partida todas acendem e depois apagam", () => {
		const telltales = new Telltales();
		telltales.startBulbCheck();
		const { stability, traction, abs } = telltales.update(inputOf(), DT);
		expect([stability, traction, abs]).toEqual(["on", "on", "on"]);
		expect(telltales.update(inputOf(), 3)).toEqual(LAMPS_IDLE);
	});

	it("o aviso diz o que mudou", () => {
		expect(describeAssists({ stability: "sport" })).toBe("Controle de estabilidade: modo esportivo");
		expect(describeAssists({ stability: "off" })).toBe("Controle de estabilidade desligado");
		expect(describeAssists({ abs: false })).toBe("ABS desligado");
	});
});
