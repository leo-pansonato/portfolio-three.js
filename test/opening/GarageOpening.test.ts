import { describe, expect, it, vi } from "vitest";
import { createInputFrame, createLookInput } from "../../src/input/InputFrame";
import GarageOpening from "../../src/opening/GarageOpening";

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function setup() {
	const log: string[] = [];
	let finishCut: ((black: boolean) => void) | null = null;
	const camera = {
		isInspecting: false,
		startInspection() {
			finishCut?.(false);
			this.isInspecting = true;
			log.push("passeio");
		},
		stopInspection() {
			if (this.isInspecting) log.push("volante");
			this.isInspecting = false;
			finishCut?.(false);
		},
		cutInspection: () => new Promise<boolean>((resolve) => (finishCut = resolve)),
	};
	const dawn = { drop: () => log.push("corte"), reveal: async () => void log.push("amanhecer") };
	const controls = { frame: createInputFrame(), look: createLookInput() };
	const hint = vi.fn();
	const player = { warmBrakes: vi.fn(), showBrakeLights: vi.fn() };
	const opening = new GarageOpening(camera as never, player as never, controls, dawn as never, hint);
	let worldReady!: () => void;
	let carReady!: () => void;
	const show = () =>
		opening.showWorld(
			new Promise((resolve) => (worldReady = resolve)),
			new Promise((resolve) => (carReady = resolve)),
		);
	const accelerate = () => {
		controls.frame.throttle = 1;
		opening.update(1 / 60);
	};
	return {
		log,
		opening,
		hint,
		show,
		accelerate,
		world: () => worldReady(),
		car: () => carReady(),
		black: () => finishCut!(true),
	};
}

describe("GarageOpening", () => {
	it("cenário e carro entram juntos, no preto", async () => {
		const { log, opening, show, world, car, black } = setup();
		opening.start();
		show();
		const entrance = opening.modelEntrance();
		world();
		await flush();
		expect(log).toEqual(["passeio"]);
		car();
		await flush();
		expect(log).toEqual(["passeio"]);
		black();
		expect(await entrance).toBe("direta");
		expect(log).toEqual(["passeio", "corte"]);
		await flush();
		expect(await opening.modelEntrance()).toBe("varredura");
	});

	it("quem já está dirigindo vê o amanhecer, sem esperar o carro", async () => {
		const { log, opening, hint, show, world, accelerate } = setup();
		opening.start();
		show();
		const entrance = opening.modelEntrance();
		accelerate();
		expect(hint).toHaveBeenLastCalledWith(null);
		await flush();
		expect(log).toEqual(["passeio", "volante"]);
		world();
		expect(await entrance).toBe("varredura");
		expect(log).toEqual(["passeio", "volante", "amanhecer"]);
	});

	it("assumir o volante no meio do corte também leva ao amanhecer", async () => {
		const { log, opening, show, world, car, accelerate } = setup();
		opening.start();
		show();
		const entrance = opening.modelEntrance();
		world();
		car();
		await flush();
		accelerate();
		expect(await entrance).toBe("varredura");
		expect(log).toEqual(["passeio", "volante", "amanhecer"]);
	});

	it("trocar de veículo no meio do corte recomeça o passeio e corta de novo", async () => {
		const { log, opening, show, world, car, black } = setup();
		opening.start();
		show();
		const entrance = opening.modelEntrance();
		world();
		car();
		await flush();
		opening.frameVehicle();
		await flush();
		expect(log).toEqual(["passeio", "passeio"]);
		black();
		expect(await entrance).toBe("direta");
	});

	it("sem passeio (movimento reduzido), o cenário aparece direto", async () => {
		const { log, opening, show, world } = setup();
		show();
		const entrance = opening.modelEntrance();
		world();
		expect(await entrance).toBe("direta");
		expect(log).toEqual(["corte"]);
	});
});
