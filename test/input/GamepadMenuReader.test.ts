import { describe, expect, it } from "vitest";
import GamepadMenuReader from "../../src/input/GamepadMenuReader";
import type { PadState } from "../../src/input/PadReader";

function setup() {
	const pad = { axes: [0, 0, 0, 0], pressed: new Array<boolean>(16).fill(false) };
	const reader = new GamepadMenuReader();
	const commands: string[] = [];
	const update = (now: number) => reader.update(pad as unknown as PadState, now, (command) => commands.push(command));
	return { pad, reader, commands, update };
}

describe("GamepadMenuReader", () => {
	it("o botão que abriu o menu só vale depois de solto", () => {
		const { pad, commands, update } = setup();
		pad.pressed[0] = true;
		update(0);
		update(1000);
		expect(commands).toEqual([]);
		pad.pressed[0] = false;
		update(1016);
		pad.pressed[0] = true;
		update(1032);
		expect(commands).toEqual(["confirm"]);
	});

	it("direção segurada repete depois de uma espera; confirmar não repete", () => {
		const { pad, commands, update } = setup();
		update(0);
		pad.axes[1] = 1;
		update(16);
		update(300);
		expect(commands).toEqual(["down"]);
		update(400);
		update(500);
		expect(commands).toEqual(["down", "down", "down"]);

		pad.axes[1] = 0;
		pad.pressed[0] = true;
		for (let now = 520; now < 3000; now += 16) update(now);
		expect(commands.filter((command) => command === "confirm")).toHaveLength(1);
	});

	it("no limite do curso o analógico não pisca, e segurado por mais de um segundo acelera", () => {
		const { pad, commands, update } = setup();
		update(0);
		for (const [i, y] of [0.6, 0.5, 0.56, 0.45].entries()) {
			pad.axes[1] = y;
			update(16 + i * 16);
		}
		expect(commands).toEqual(["down"]);
		const count = (from: number, to: number) => {
			const before = commands.length;
			for (let now = from; now < to; now += 8) update(now);
			return commands.length - before;
		};
		const slow = count(500, 1000);
		expect(count(1400, 1900)).toBeGreaterThan(slow * 1.8);
	});

	it("os quatro botões têm comandos próprios", () => {
		const { pad, commands, update } = setup();
		update(0);
		for (const button of [0, 1, 2, 3, 4, 5]) {
			pad.pressed[button] = true;
			update(10);
			pad.pressed[button] = false;
			update(20);
		}
		expect(commands).toEqual(["confirm", "back", "action", "extra", "previousTab", "nextTab"]);
	});
});
