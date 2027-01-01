import { describe, expect, it, vi } from "vitest";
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
			if (this.isInspecting) log.push("fim");
			this.isInspecting = false;
			finishWait?.(false);
		},
		inspectionRevealTime: () => new Promise<boolean>((resolve) => (finishWait = resolve)),
	};
	const dawn = { drop: () => log.push("direto"), reveal: async () => void log.push("amanhecer") };
	const player = { warmBrakes: vi.fn(), showBrakeLights: vi.fn() };
	const opening = new GarageOpening(camera as never, player as never, dawn as never);
	let worldReady!: () => void;
	let carReady!: () => void;
	const show = () =>
		opening.showWorld(
			new Promise((resolve) => (worldReady = resolve)),
			new Promise((resolve) => (carReady = resolve)),
		);
	/** O jogador escolheu outra coisa */
	const leave = () => {
		camera.stopInspection();
		opening.update(1 / 60);
	};
	return {
		log,
		opening,
		show,
		leave,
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

	it("a luz de freio acende aos poucos na tomada da lanterna e apaga ao fim do passeio", () => {
		const { opening, shot, player, leave } = setup();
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
		leave();
		expect(level()).toBe(0);
	});

	it("com o passeio já encerrado, o amanhecer não espera o carro", async () => {
		const { log, opening, show, world, leave } = setup();
		opening.start();
		show();
		const entrance = opening.modelEntrance();
		leave();
		await flush();
		expect(log).toEqual(["passeio", "fim"]);
		world();
		expect(await entrance).toBe("varredura");
		expect(log).toEqual(["passeio", "fim", "amanhecer"]);
	});

	it("encerrar o passeio durante a espera também leva ao amanhecer", async () => {
		const { log, opening, show, world, car, leave } = setup();
		opening.start();
		show();
		const entrance = opening.modelEntrance();
		world();
		car();
		await flush();
		leave();
		expect(await entrance).toBe("varredura");
		expect(log).toEqual(["passeio", "fim", "amanhecer"]);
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
