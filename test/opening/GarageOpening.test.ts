import { describe, expect, it, vi } from "vitest";
import { createInputFrame, createLookInput } from "../../src/input/InputFrame";
import GarageOpening from "../../src/opening/GarageOpening";

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function setup() {
	const log: string[] = [];
	let finishWait: ((arrived: boolean) => void) | null = null;
	let onShot: (name: string) => void = () => {};
	const camera = {
		isInspecting: false,
		startInspection(handler: (name: string) => void) {
			onShot = handler;
			onShot("roda");
			finishWait?.(false);
			this.isInspecting = true;
			log.push("passeio");
		},
		stopInspection() {
			if (this.isInspecting) log.push("volante");
			this.isInspecting = false;
			finishWait?.(false);
		},
		inspectionRevealTime: () => new Promise<boolean>((resolve) => (finishWait = resolve)),
	};
	const dawn = { drop: () => log.push("direto"), reveal: async () => void log.push("amanhecer") };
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
		revealTime: () => finishWait!(true),
		shot: (name: string) => onShot(name),
		player,
	};
}

describe("GarageOpening", () => {
	it("na hora certa da tomada, o amanhecer revela o cenário e a varredura lenta, o carro", async () => {
		const { log, opening, show, world, car, revealTime } = setup();
		opening.start();
		show();
		const entrance = opening.modelEntrance();
		world();
		await flush();
		expect(log).toEqual(["passeio"]);
		car();
		await flush();
		expect(log).toEqual(["passeio"]);
		revealTime();
		expect(await entrance).toBe("close-dianteiro");
		expect(log).toEqual(["passeio", "amanhecer"]);
		await flush();
		expect(await opening.modelEntrance()).toBe("varredura");
	});

	it("numa tomada da traseira, a varredura sai de lá", async () => {
		const { opening, show, world, car, revealTime, shot } = setup();
		opening.start();
		show();
		const entrance = opening.modelEntrance();
		world();
		car();
		shot("lanterna");
		await flush();
		revealTime();
		expect(await entrance).toBe("close-traseiro");
	});

	it("a luz de freio acende aos poucos na tomada da lanterna e apaga ao assumir o volante", () => {
		const { opening, shot, player, accelerate } = setup();
		opening.start();
		const level = () => player.showBrakeLights.mock.lastCall![0];
		opening.update(2);
		expect(level()).toBe(0);
		shot("lanterna");
		opening.update(1);
		expect(level()).toBe(0);
		opening.update(0.35);
		expect(level()).toBeGreaterThan(0);
		expect(level()).toBeLessThan(1);
		opening.update(0.5);
		expect(level()).toBe(1);
		accelerate();
		expect(level()).toBe(0);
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

	it("assumir o volante durante a espera também leva ao amanhecer", async () => {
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

	it("trocar de veículo durante a espera recomeça o passeio e espera de novo", async () => {
		const { log, opening, show, world, car, revealTime } = setup();
		opening.start();
		show();
		const entrance = opening.modelEntrance();
		world();
		car();
		await flush();
		opening.frameVehicle();
		await flush();
		expect(log).toEqual(["passeio", "passeio"]);
		revealTime();
		expect(await entrance).toBe("close-dianteiro");
	});

	it("sem passeio (movimento reduzido), o cenário aparece direto", async () => {
		const { log, opening, show, world } = setup();
		show();
		const entrance = opening.modelEntrance();
		world();
		expect(await entrance).toBe("direta");
		expect(log).toEqual(["direto"]);
	});
});
