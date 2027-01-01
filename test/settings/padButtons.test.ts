import { describe, expect, it } from "vitest";
import { PAD } from "../../src/input/padLayout";
import { assignButton, findScheme, PAD_SCHEMES, resolveButtons } from "../../src/settings/padButtons";
import { parseSettings } from "../../src/settings/settings";

describe("botões do controle", () => {
	it("trocar dá ao outro comando o botão que este largou", () => {
		const buttons = resolveButtons(assignButton({}, "boost", PAD.north));
		expect(buttons.boost).toBe(PAD.north);
		expect(buttons.cycleCamera).toBe(PAD.r1);
	});

	it("quem recebe um botão sem largar nenhum deixa o outro sem botão", () => {
		const chosen = assignButton({}, "toggleAbs", PAD.north);
		expect(resolveButtons(chosen).cycleCamera).toBeUndefined();
		expect(assignButton(chosen, "cycleCamera", PAD.north)).toEqual({});
	});

	it("o botão de pausa é reservado", () => {
		expect(assignButton({}, "boost", PAD.start)).toEqual({});
	});

	it("acelerar num botão simples é permitido", () => {
		expect(resolveButtons(assignButton({}, "throttle", PAD.south)).handbrake).toBe(PAD.r2);
	});

	it("nenhum esquema pronto repete botão, e a tela reconhece cada um", () => {
		PAD_SCHEMES.forEach(({ buttons }, i) => {
			const used = Object.values(resolveButtons(buttons));
			expect(new Set(used).size).toBe(used.length);
			expect(findScheme(buttons)).toBe(i);
		});
		expect(findScheme({ boost: PAD.north })).toBe(-1);
	});

	it("o que estava guardado estragado volta ao padrão", () => {
		const { pad } = parseSettings({
			pad: {
				buttons: { boost: 3, handbrake: 3, brake: 99, inventado: 1, shiftUp: -1 },
				symbols: "sega",
				rumble: 4,
				layouts: { x: 1 },
			},
		});
		expect(pad).toEqual({ buttons: { handbrake: 3, shiftUp: -1 }, symbols: "auto", rumble: 0.7, layouts: {} });
	});
});
