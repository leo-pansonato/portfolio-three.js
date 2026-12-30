import { describe, expect, it } from "vitest";
import GamepadMenuReader from "../../src/input/GamepadMenuReader";

function setup() {
	const pad = { axes: [0, 0], buttons: Array.from({ length: 16 }, () => ({ pressed: false })) };
	const reader = new GamepadMenuReader();
	const commands: string[] = [];
	const update = (now: number) => reader.update(pad as unknown as Gamepad, now, (command) => commands.push(command));
	return { pad, reader, commands, update };
}

describe("GamepadMenuReader", () => {
	it("o botão que abriu o menu só vale depois de solto", () => {
		const { pad, commands, update } = setup();
		pad.buttons[0].pressed = true;
		update(0);
		update(1000);
		expect(commands).toEqual([]);
		pad.buttons[0].pressed = false;
		update(1016);
		pad.buttons[0].pressed = true;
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
		pad.buttons[0].pressed = true;
		for (let now = 520; now < 3000; now += 16) update(now);
		expect(commands.filter((command) => command === "confirm")).toHaveLength(1);
	});
});
