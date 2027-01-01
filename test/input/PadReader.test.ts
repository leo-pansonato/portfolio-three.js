import { afterEach, describe, expect, it, vi } from "vitest";
import { isPadLayout, knownLayout, PAD, padFamily, padName } from "../../src/input/padLayout";
import PadReader, { chosenSource, restingAxes, revealRest } from "../../src/input/PadReader";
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
		["Revolution Pro Controller (Vendor: 146b Product: 0d01)", "generic", "Controle"],
		["Pro Controller (STANDARD GAMEPAD)", "nintendo", "Controle da Nintendo"],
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

	it("com dois controles, vale o último usado; se ele some, o outro assume e quem ouve fica sabendo", () => {
		const [first, second] = [createPad(), createPad({ index: 1, id: DUALSENSE })];
		const { pads, reader } = setup(first, second);
		expect(reader.active!.index).toBe(0);
		second.axes[0] = 0.3; // folga
		reader.update(0);
		expect(reader.active!.index).toBe(0);
		pressButton(second, PAD.south);
		reader.update(16);
		reader.update(32);
		expect(reader.active!.index).toBe(1);
		expect(reader.lost).toBe(false);
		pads[1] = null;
		reader.update(48);
		expect([reader.active!.index, reader.lost]).toEqual([0, true]);
		reader.update(64);
		expect(reader.lost).toBe(false);
		pads[0] = null;
		reader.update(80);
		expect(reader.active).toBeNull();
	});

	it("volante em movimento não perde a direção para um botão do outro controle; parado, cede", () => {
		const wheel = createPad({ id: "volante", mapping: "", axes: [0, 1, 1, 0] });
		const pad = createPad({ index: 1 });
		const { reader } = setup(wheel, pad);
		pressButton(pad, PAD.south);
		reader.update(0);
		expect(reader.active!.index).toBe(1);
		pressButton(pad, PAD.south, false);
		wheel.axes[0] = 0.7; // girar o volante basta para assumir
		reader.update(4000);
		expect(reader.active!.index).toBe(0);
		pressButton(pad, PAD.r3);
		reader.update(5000);
		expect(reader.active!.index).toBe(0);
		pressButton(pad, PAD.r3, false);
		reader.update(8000);
		pressButton(pad, PAD.r3);
		reader.update(8016);
		expect(reader.active!.index).toBe(1);
	});

	it("eixo que repousa fora do centro não conta como uso", () => {
		const wheel = createPad({ id: "volante", mapping: "", axes: [0, 1, 1, 0] });
		const { reader } = setup(wheel);
		reader.update(16);
		expect(reader.active!.used).toBe(false);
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

	it("gatilho que chega como botão e como eixo vale pelo eixo", () => {
		const pad = createRawPad("novo");
		const rest = restingAxes(source(pad));
		pressButton(pad, 7);
		expect(chosenSource(source(pad), rest, false)).toBe("b7");
		pad.axes[4] = 0.2;
		expect(chosenSource(source(pad), rest, false)).toBe("a4");
	});

	it("pedal que repousa em 1 e vai a −1 responde no curso todo", () => {
		const pad = createPad({ id: "volante", mapping: "", axes: [0, 1, 1, 0] });
		const rest = restingAxes(source(pad));
		pad.axes[2] = -1;
		expect(chosenSource(source(pad), rest, false)).toBe("a2~");
		const buttons = new Array<string>(16).fill("");
		buttons[PAD.r2] = "a2~";
		const { reader } = setup(pad);
		reader.setLayouts({ volante: { buttons, axes: ["a0", "", "", ""] } });
		for (const [axis, value] of [
			[1, 0],
			[0.5, 0.25],
			[-1, 1],
		]) {
			pad.axes[2] = axis;
			reader.update();
			expect(reader.active!.values[PAD.r2]).toBe(value);
		}
	});

	it("gatilho que só mostra o repouso no primeiro toque não é tomado por um movimento", () => {
		const before = [0, 0, 0.4];
		expect(revealRest({ axes: [0, -0.97, 1] }, before, before)).toEqual([0, -1, 0.4]);
		expect(revealRest({ axes: [0, 0.5, 0.4] }, before, before)).toBe(before);
	});

	it("só aceita mapeamentos inteiros e bem escritos", () => {
		const layout = knownLayout(DUALSENSE_RAW)!;
		expect(isPadLayout(layout)).toBe(true);
		expect(isPadLayout({ ...layout, axes: ["a0"] })).toBe(false);
		expect(isPadLayout({ ...layout, buttons: layout.buttons.with(0, "x1") })).toBe(false);
		expect(isPadLayout(null)).toBe(false);
	});
});
