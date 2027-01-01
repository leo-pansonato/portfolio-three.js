import { afterEach, describe, expect, it, vi } from "vitest";
import { isPadLayout, knownLayout, PAD, padFamily, padName } from "../../src/input/padLayout";
import PadReader, { chosenSource, restingAxes } from "../../src/input/PadReader";
import { createPad, createRawPad, DUALSENSE, DUALSENSE_RAW, FakePad, pressButton, XBOX_RAW } from "../support/pads";

function setup(...pads: (FakePad | null)[]) {
	vi.stubGlobal("navigator", { getGamepads: () => pads });
	const reader = new PadReader();
	reader.update();
	const pressed = () => {
		reader.update();
		return reader.active!.pressed.flatMap((on, i) => (on ? [i] : []));
	};
	return { pads, reader, pressed };
}

afterEach(() => vi.unstubAllGlobals());

describe("família do controle", () => {
	it.each([
		[DUALSENSE, "playstation", "Controle do PS5"],
		[DUALSENSE_RAW, "playstation", "Controle do PS5"],
		["Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)", "playstation", "Controle do PS4"],
		["DUALSHOCK 4 Wireless Controller Extended Gamepad", "playstation", "Controle do PS4"],
		["Xbox 360 Controller (XInput STANDARD GAMEPAD)", "xbox", "Controle do Xbox"],
		["Xbox Wireless Controller (STANDARD GAMEPAD)", "xbox", "Controle do Xbox"],
		["xinput", "xbox", "Controle do Xbox"],
		["Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)", "nintendo", "Controle da Nintendo"],
		["79-6-Generic USB Joystick", "generic", "Controle"],
	])("%s", (id, family, name) => {
		expect(padFamily(id)).toBe(family);
		expect(padName(id)).toBe(name);
	});
});

describe("PadReader", () => {
	it("controle da Sony sem tradução: botões, gatilhos e direcional no lugar certo", () => {
		const pad = createRawPad(DUALSENSE_RAW);
		const { reader, pressed } = setup(pad);
		expect(reader.active!.mapped).toBe(true);
		expect(pressed()).toEqual([]);

		pressButton(pad, 1); // cruz
		pressButton(pad, 9); // Options
		expect(pressed()).toEqual([PAD.south, PAD.start]);
		pressButton(pad, 1, false);
		pressButton(pad, 9, false);

		pad.axes[4] = 0; // gatilho direito no meio
		pad.axes[3] = -1;
		reader.update();
		expect(reader.active!.values[PAD.r2]).toBeCloseTo(0.5, 10);
		expect(reader.active!.values[PAD.l2]).toBe(0);
		pad.axes[4] = -1;

		pad.axes[9] = -1;
		expect(pressed()).toEqual([PAD.up]);
		pad.axes[9] = (2 * 3) / 7 - 1; // diagonal: baixo e direita
		expect(pressed()).toEqual([PAD.down, PAD.right]);
		pad.axes[9] = (2 * 7) / 7 - 1; // cima e esquerda
		expect(pressed()).toEqual([PAD.up, PAD.left]);
		pad.axes[9] = 9 / 7;
		expect(pressed()).toEqual([]);

		pad.axes[5] = 0.7; // analógico direito, vertical
		reader.update();
		expect(reader.active!.axes).toEqual([0, 0, 0, 0.7]);
	});

	it("Xbox por Bluetooth sem tradução pula os botões vagos", () => {
		const pad = createRawPad(XBOX_RAW);
		const { pressed } = setup(pad);
		for (const index of [0, 3, 7, 11]) pressButton(pad, index);
		expect(pressed()).toEqual([PAD.south, PAD.west, PAD.r1, PAD.start]);
	});

	it("gatilho em eixo que ainda não se mexeu vale zero, e não meio curso", () => {
		const pad = createRawPad(DUALSENSE_RAW);
		pad.axes[3] = pad.axes[4] = pad.axes[9] = 0;
		const { reader, pressed } = setup(pad);
		expect(pressed()).toEqual([]);
		pad.axes[4] = 1;
		reader.update();
		expect(reader.active!.values[PAD.r2]).toBe(1);
		pad.axes[4] = 0;
		reader.update();
		expect(reader.active!.values[PAD.r2]).toBe(0.5);
	});

	it("controle desconhecido fica marcado até o jogador ensinar os botões", () => {
		const pad = createRawPad("1234-5678-Marca qualquer");
		const { reader, pressed } = setup(pad);
		expect(reader.active!.mapped).toBe(false);
		const buttons = new Array<string>(16).fill("");
		buttons[PAD.south] = "b7";
		buttons[PAD.r2] = "a2+";
		reader.setLayouts({ [pad.id]: { buttons, axes: ["a0-", "a1", "", ""] } });
		pressButton(pad, 7);
		pad.axes[2] = 0.8;
		pad.axes[0] = 0.4;
		expect(pressed()).toEqual([PAD.south, PAD.r2]);
		expect(reader.active!.mapped).toBe(true);
		expect(reader.active!.axes).toEqual([-0.4, 0, 0, 0]);
	});

	it("com dois controles, vale o último em que se apertou um botão; se ele some, o outro assume", () => {
		const [first, second] = [createPad(), createPad({ index: 1, id: DUALSENSE })];
		const { pads, reader } = setup(first, second);
		expect(reader.active!.index).toBe(0);
		second.axes[0] = 1; // analógico não troca: pode ser folga
		reader.update();
		expect(reader.active!.index).toBe(0);
		pressButton(second, PAD.south);
		reader.update();
		reader.update();
		expect(reader.active!.index).toBe(1);
		pads[1] = null;
		reader.update();
		expect(reader.active!.index).toBe(0);
		pads[0] = null;
		reader.update();
		expect(reader.active).toBeNull();
	});
});

describe("configuração de um controle novo", () => {
	const source = (pad: FakePad) => pad as unknown as Gamepad;

	it("reconhece botão, gatilho, direcional e analógico a partir do repouso", () => {
		const pad = createRawPad("novo");
		const rest = restingAxes(source(pad));
		const chosen = (axis = false) => chosenSource(source(pad), rest, axis);
		expect(chosen()).toBeNull();
		pressButton(pad, 5);
		expect(chosen()).toBe("b5");
		pressButton(pad, 5, false);
		pad.axes[4] = 0.5;
		expect(chosen()).toBe("a4");
		pad.axes[4] = -1;
		pad.axes[9] = (2 * 1) / 7 - 1;
		expect(chosen()).toBeNull(); // diagonal: ainda não dá para saber
		pad.axes[9] = (2 * 6) / 7 - 1;
		expect(chosen()).toBe("h9l");
		pad.axes[9] = 9 / 7;
		pad.axes[1] = -1;
		expect(chosen()).toBe("a1-");
		expect(chosen(true)).toBe("a1-");
		pad.axes[1] = 1;
		expect(chosen(true)).toBe("a1");
	});

	it("só aceita mapeamentos inteiros e bem escritos", () => {
		const layout = knownLayout(DUALSENSE_RAW)!;
		expect(isPadLayout(layout)).toBe(true);
		expect(isPadLayout({ ...layout, axes: ["a0"] })).toBe(false);
		expect(isPadLayout({ ...layout, buttons: layout.buttons.with(0, "x1") })).toBe(false);
		expect(isPadLayout(null)).toBe(false);
	});
});
