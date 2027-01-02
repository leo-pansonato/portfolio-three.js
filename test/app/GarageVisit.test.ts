import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import GarageVisit, { GarageEvents } from "../../src/app/GarageVisit";
import { VEHICLE_DEFINITIONS } from "../../src/data/vehicles";
import garage from "../../src/data/world/garage.json";
import { createInputFrame } from "../../src/input/InputFrame";

const [M4, G63] = ["bmw_f82", "mercedes_g63"];

function setup(cars: readonly string[] = [M4, G63]) {
	/** `owned`: carros do jogador; null = ainda não escolheu o primeiro */
	const world = { night: false, cars, owned: cars as readonly string[] | null };
	const owned = () => world.owned ?? [];
	const pose = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
	const player = {
		vehicleId: M4,
		standIn: false,
		isModelComplete: true,
		chassisPose: pose,
		arrive: vi.fn(({ x, z }: { x: number; z: number }) => pose.position.set(x, 0, z)),
		getDefinition: () => VEHICLE_DEFINITIONS[player.vehicleId],
	};
	const view = { lookAt: vi.fn(), show: vi.fn() };
	const camera = {
		garage: view,
		enterGarage: vi.fn(),
		leaveGarage: vi.fn(),
		exitGarage: vi.fn(),
		stopInspection: vi.fn(),
	};
	const opening = { start: vi.fn() };
	const shown = new Map<number, boolean>();
	const solid = new Map<number, boolean>();
	const parked = {
		set: vi.fn(),
		show: (bay: number, value: boolean) => shown.set(bay, value),
		setSolid: (bay: number, value: boolean) => solid.set(bay, value),
		isLoaded: () => true,
		at: () => null,
		dispose: vi.fn(),
	};
	const track = { openGate: vi.fn(), castShadows: vi.fn() };
	const events = {
		cars: () => world.cars,
		owns: (id) => owned().includes(id),
		canDrive: (id) => world.owned === null || owned().includes(id),
		definition: (id) => VEHICLE_DEFINITIONS[id],
		isNight: () => world.night,
		takeCar: vi.fn((id: string) => {
			player.vehicleId = id;
			player.isModelComplete = false;
		}),
		onPhaseChange: vi.fn(),
		onStart: vi.fn(),
		onLeave: vi.fn(),
		turnDestination: vi.fn(),
	} satisfies GarageEvents;
	const visit = new GarageVisit(
		player as never,
		camera as never,
		opening as never,
		parked as never,
		() => track as never,
		events,
	);
	const frame = createInputFrame();
	/** Um quadro com o acelerador nesta posição */
	const step = (throttle = 0) => {
		Object.assign(frame, createInputFrame(), { throttle });
		visit.readControls(frame);
		visit.update();
		return frame;
	};
	return { world, player, view, camera, opening, parked, shown, solid, track, events, visit, step };
}

const state = ({ visit }: ReturnType<typeof setup>) => visit.store.getState();

describe("GarageVisit", () => {
	it("começa diante do carro em uso, parado na vaga dele, e os outros ficam expostos", () => {
		const scene = setup();
		scene.player.vehicleId = G63;
		scene.visit.enter();
		expect(state(scene)).toEqual({ phase: "choosing", bays: [M4, G63, null], focus: 1 });
		expect(scene.player.chassisPose.position.z).toBe(garage.bays[1]);
		expect(scene.camera.enterGarage).toHaveBeenCalledWith(garage.bays[1]);
		expect(scene.step()).toMatchObject({ throttle: 0, handbrake: true });
		expect([...scene.shown.values()]).toEqual([true, false, true]);
		expect([0, 1, 2].map((bay) => scene.solid.get(bay))).toEqual([true, false, true]);
	});

	it("andar pelas vagas não troca o carro em uso e para nas pontas", () => {
		const scene = setup();
		scene.visit.enter();
		for (const command of ["right", "right", "right"] as const) scene.visit.command(command);
		expect(state(scene).focus).toBe(2);
		expect(scene.view.lookAt.mock.calls.flat()).toEqual([garage.bays[1], garage.bays[2]]);
		scene.visit.command("left");
		expect(state(scene).focus).toBe(1);
		expect(scene.events.takeCar).not.toHaveBeenCalled();
	});

	it("confirmar outro carro o põe em uso, e o modelo exposto fica até o novo aparecer", () => {
		const scene = setup();
		scene.visit.enter();
		scene.visit.command("right");
		scene.visit.drive();
		expect(scene.events.takeCar).toHaveBeenCalledExactlyOnceWith(G63);
		expect(scene.player.chassisPose.position.z).toBe(garage.bays[1]);
		expect(scene.track.openGate).toHaveBeenCalledWith(1);
		expect(scene.camera.leaveGarage).toHaveBeenCalledOnce();
		expect(state(scene).phase).toBe("leaving");
		// o anterior volta a ser exposto; o novo ainda não anda
		expect(scene.step(1).throttle).toBe(0);
		expect([...scene.shown.values()]).toEqual([true, true, true]);
		scene.player.isModelComplete = true;
		scene.step(1);
		expect([...scene.shown.values()]).toEqual([true, false, true]);
		expect(scene.player.standIn).toBe(false);
		expect(scene.step(1).throttle).toBe(1);
	});

	it("o acelerador dirige, mas não o que já estava apertado", () => {
		const scene = setup();
		scene.visit.enter();
		scene.step(1);
		expect(state(scene).phase).toBe("choosing");
		scene.step(0);
		scene.step(1);
		expect(state(scene).phase).toBe("leaving");
	});

	it("de madrugada, o pedido de dirigir espera o cenário; escolher outra vaga o cancela", () => {
		const scene = setup();
		scene.world.night = true;
		scene.visit.enter();
		scene.visit.drive();
		scene.step();
		expect(state(scene).phase).toBe("choosing");
		scene.visit.command("right");
		scene.world.night = false;
		scene.step();
		expect(state(scene).phase).toBe("choosing");

		scene.world.night = true;
		scene.visit.drive();
		scene.world.night = false;
		scene.step();
		expect(state(scene).phase).toBe("leaving");
		expect(scene.player.vehicleId).toBe(G63);
	});

	it("o passeio da abertura só começa se ninguém escolheu nada antes, e qualquer escolha o encerra", () => {
		const scene = setup();
		scene.visit.enter("details");
		scene.visit.startOpening();
		expect(scene.opening.start).toHaveBeenCalledOnce();
		scene.visit.command("back");
		expect(scene.camera.stopInspection).toHaveBeenCalledOnce();
		expect(state(scene).phase).toBe("choosing");
		scene.visit.startOpening();
		expect(scene.opening.start).toHaveBeenCalledOnce();
	});

	it("do passeio da abertura não se dirige: clique, tecla e acelerador só levam à vaga", () => {
		const ways: ((scene: ReturnType<typeof setup>) => unknown)[] = [
			({ visit }) => visit.choose(),
			({ visit }) => visit.command("confirm"),
			({ visit }) => visit.command("right"),
			({ visit }) => visit.back(),
			({ step }) => (step(0), step(1), step(1)),
		];
		for (const skip of ways) {
			const scene = setup();
			scene.visit.enter("details");
			scene.visit.startOpening();
			scene.visit.drive();
			expect(state(scene).phase).toBe("details");
			skip(scene);
			expect(state(scene)).toMatchObject({ phase: "choosing", focus: 0 });
			expect(scene.camera.stopInspection).toHaveBeenCalledOnce();
			expect(scene.events.onStart).not.toHaveBeenCalled();
		}
	});

	it("a tunagem põe o carro em foco em uso, não deixa dirigir e volta para a mesma vaga", () => {
		const scene = setup();
		const { visit } = scene;
		visit.enter();
		visit.command("right");
		visit.tune();
		expect(state(scene)).toMatchObject({ phase: "tuning", focus: 1 });
		expect(scene.player.vehicleId).toBe(G63);
		scene.step(0);
		expect(scene.step(1)).toMatchObject({ throttle: 0, handbrake: true });
		visit.refresh();
		expect(state(scene).phase).toBe("tuning");

		// com a tela aberta, as teclas são dela; sem ela, voltar sai da tunagem
		const onCommand = vi.fn();
		visit.store.onCommand = onCommand;
		visit.command("left");
		expect(visit.back()).toBe(true);
		expect(onCommand.mock.calls.flat()).toEqual(["left", "back"]);
		visit.store.onCommand = null;
		expect(visit.back()).toBe(true);
		expect(state(scene)).toMatchObject({ phase: "choosing", focus: 1 });
		expect(scene.view.show).toHaveBeenLastCalledWith("bay");
		expect(visit.back()).toBe(false);
	});

	it("pedida de madrugada, a tunagem abre quando o cenário aparece", () => {
		const scene = setup();
		scene.world.night = true;
		scene.visit.enter();
		scene.visit.command("right");
		scene.visit.tune();
		scene.step();
		expect(state(scene).phase).toBe("choosing");
		scene.world.night = false;
		scene.step();
		expect(state(scene)).toMatchObject({ phase: "tuning", focus: 1 });
	});

	it("antes do primeiro carro, todos podem ser dirigidos, mas nenhum vai à tunagem", () => {
		const scene = setup();
		scene.world.owned = null;
		scene.visit.enter();
		scene.visit.command("right");
		scene.visit.tune();
		expect(state(scene).phase).toBe("choosing");
		scene.visit.drive();
		expect(state(scene).phase).toBe("leaving");
		expect(scene.player.vehicleId).toBe(G63);
	});

	it("do carro à venda não se sai nem com o acelerador, e os demais comandos vão para os botões da tela", () => {
		const scene = setup();
		scene.world.owned = [M4];
		scene.visit.enter();
		const onCommand = vi.fn();
		scene.visit.store.onCommand = onCommand;
		scene.visit.command("right");
		for (const command of ["confirm", "action", "extra", "back"] as const) scene.visit.command(command);
		expect(onCommand.mock.calls.flat()).toEqual(["confirm", "action", "extra", "back"]);
		scene.visit.tune();
		scene.visit.drive();
		scene.step(0);
		scene.step(1);
		expect(state(scene)).toMatchObject({ phase: "choosing", focus: 1 });
		expect(scene.events.takeCar).not.toHaveBeenCalled();
	});

	it("passar do portão avisa uma vez; voltar a escolher recomeça a visita", () => {
		const scene = setup();
		scene.visit.enter();
		scene.visit.drive();
		scene.step(1);
		expect(scene.events.onLeave).not.toHaveBeenCalled();
		scene.player.chassisPose.position.x = garage.room.x[1] + 4;
		scene.step(1);
		scene.step(1);
		expect(scene.events.onLeave).toHaveBeenCalledOnce();

		scene.visit.enter();
		expect(state(scene)).toMatchObject({ phase: "choosing", focus: 0 });
		expect(scene.player.chassisPose.position.x).toBe(0);
	});

	it("da vaga livre não se sai", () => {
		const scene = setup([M4]);
		scene.visit.enter();
		scene.visit.command("right");
		scene.visit.drive();
		expect(state(scene).phase).toBe("choosing");
	});

	it("vender o carro em uso passa ao primeiro do jogador, com o vendido ainda à vista; comprar não mexe no foco", () => {
		const scene = setup([G63, M4]);
		scene.visit.enter();
		expect(state(scene).focus).toBe(1);
		scene.world.owned = [G63];
		scene.visit.refresh();
		expect(scene.player.vehicleId).toBe(G63);
		expect(state(scene)).toMatchObject({ bays: [G63, M4, null], focus: 1 });
		scene.world.owned = [G63, M4];
		scene.visit.refresh();
		expect(scene.player.vehicleId).toBe(G63);
		expect(state(scene)).toMatchObject({ bays: [G63, M4, null], focus: 1 });
	});

	it("a câmera segue o carro que mostrava quando ele muda de vaga, e o passeio do carro trocado acaba", () => {
		const scene = setup();
		scene.visit.enter();
		scene.visit.command("right");
		scene.world.cars = [G63];
		scene.world.owned = [G63];
		scene.visit.refresh();
		expect(scene.player.vehicleId).toBe(G63);
		expect(state(scene)).toMatchObject({ bays: [G63, null, null], focus: 0 });

		const touring = setup();
		touring.visit.enter("details");
		touring.visit.startOpening();
		touring.world.cars = [G63];
		touring.world.owned = [G63];
		touring.visit.refresh();
		expect(touring.camera.stopInspection).toHaveBeenCalledOnce();
		expect(state(touring).phase).toBe("choosing");
	});

	it("se o modelo do carro escolhido não vem, o carro de luz assume e anda", () => {
		const scene = setup();
		scene.visit.enter();
		scene.visit.command("right");
		scene.visit.drive();
		expect(scene.step(1).throttle).toBe(0);
		scene.player.standIn = false;
		scene.step(1);
		expect(scene.step(1).throttle).toBe(1);
		expect(scene.shown.get(1)).toBe(false);
	});

	it("sair da garagem devolve o carro, a câmera e os comandos", () => {
		const scene = setup();
		scene.visit.enter();
		scene.visit.exit();
		expect(scene.visit.active).toBe(false);
		expect(scene.camera.exitGarage).toHaveBeenCalledOnce();
		expect(scene.parked.dispose).toHaveBeenCalledOnce();
		expect(scene.step(1).throttle).toBe(1);
	});
});
