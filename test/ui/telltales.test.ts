import { describe, expect, it } from "vitest";
import { VEHICLE_DEFINITIONS } from "../../src/data/vehicles";
import Telltales, { describeAssists, LAMPS_IDLE, TelltaleInput } from "../../src/ui/telltales";
import { createAssistSettings } from "../../src/vehicle/assists/DriverAssists";

const DT = 1 / 60;

function inputOf(change: Partial<TelltaleInput> = {}): TelltaleInput {
	return {
		settings: createAssistSettings(),
		stabilityActing: false,
		tractionActing: false,
		absActing: false,
		handbrake: false,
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

	it("ABS e tração acendem desligados; freio de mão, puxado", () => {
		const settings = { ...createAssistSettings(), abs: false, traction: false };
		expect(new Telltales().update(inputOf({ settings, handbrake: true }), DT)).toEqual({
			...LAMPS_IDLE,
			abs: "on",
			absOff: true,
			traction: "on",
			tractionOff: true,
			parking: "on",
		});
	});

	it("na partida todas acendem e depois apagam", () => {
		const telltales = new Telltales();
		telltales.startBulbCheck();
		const { stability, traction, abs, parking } = telltales.update(inputOf(), DT);
		expect([stability, traction, abs, parking]).toEqual(["on", "on", "on", "on"]);
		expect(telltales.update(inputOf(), 3)).toEqual(LAMPS_IDLE);
	});

	it("o aviso usa os nomes do carro", () => {
		expect(describeAssists(VEHICLE_DEFINITIONS.bmw_f82.assists, { stability: "sport" })).toBe("DSC: modo MDM");
		expect(describeAssists(VEHICLE_DEFINITIONS.mercedes_g63.assists, { stability: "off" })).toBe("ESP desligado");
		expect(describeAssists(VEHICLE_DEFINITIONS.bmw_f82.assists, { abs: false })).toBe("ABS desligado");
	});
});
