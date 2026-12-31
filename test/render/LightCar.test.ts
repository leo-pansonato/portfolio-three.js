import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { VEHICLE_DEFINITIONS } from "../../src/data/vehicles";
import ModelLoader from "../../src/loaders/ModelLoader";
import RapierPhysicsWorld from "../../src/physics/RapierPhysicsWorld";
import { NIGHT_LAYER } from "../../src/render/layers";
import LightCar from "../../src/render/LightCar";
import VehicleView from "../../src/render/VehicleView";
import VehiclePhysics from "../../src/vehicle/VehiclePhysics";
import VehicleManager from "../../src/managers/VehicleManager";
import { NO_SURFACE } from "../support/surface";

const [bmw, g63] = Object.values(VEHICLE_DEFINITIONS);
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

function createLightCar(fail = false): LightCar {
	const loader = { setMeshoptDecoder: vi.fn(), load: vi.fn() };
	loader.load.mockImplementation((path: string, onLoad: (gltf: object) => void, _p: unknown, onError: () => void) => {
		if (fail) return onError();
		expect(path).toMatch(/\.light\.glb$/);
		const scene = new THREE.Group();
		const shell = new THREE.Mesh(new THREE.BoxGeometry());
		shell.name = "luz";
		scene.add(shell, new THREE.LineSegments(new THREE.BufferGeometry()));
		onLoad({ scene });
	});
	return new LightCar(new ModelLoader(loader as never));
}

/** Veículo cujo modelo completo só chega quando `finish` é chamado */
async function createView(lightCar: LightCar, options: { broken?: boolean } = {}) {
	const scene = new THREE.Scene();
	const physics = await RapierPhysicsWorld.create(scene);
	const finish: (() => void)[] = [];
	const manager = new VehicleManager();
	vi.spyOn(manager, "loadVehicle").mockImplementation(async () => {
		await new Promise<void>((resolve) => finish.push(resolve));
		const wheels = Array.from({ length: 4 }, () => new THREE.Group());
		return { body: new THREE.Group(), wheels, isFallback: options.broken };
	});
	const view = new VehicleView(scene, physics, NO_SURFACE, manager, null, lightCar);
	const lights = () => scene.children.filter((child) => child.getObjectByName("luz")).length;
	const run = (seconds: number) => {
		for (let t = 0; t < seconds; t += 1 / 60) view.update(1 / 60);
	};
	const show = (definition: typeof bmw) => {
		view.setVehicle(definition, new VehiclePhysics(physics, NO_SURFACE, definition));
		return view.load();
	};
	return { scene, view, show, finish, lights, run };
}

describe("LightCar", () => {
	it("ocupa o lugar do veículo e só sai quando a varredura termina de revelar o modelo completo", async () => {
		const { scene, view, show, finish, lights, run } = await createView(createLightCar());
		const revealed = vi.fn();
		view.onReveal = revealed;
		const loading = show(bmw);
		await settle();
		expect(lights()).toBe(5);
		scene
			.getObjectByName("luz")!
			.parent!.traverse((child) => expect(child.layers.isEnabled(NIGHT_LAYER)).toBe(true));

		view.update(1 / 60);
		const pivot = view.mesh.position.clone();

		finish[0]();
		await loading;
		run(0.5);
		// a câmera mira a mesh: ela não pode pular na troca
		expect(view.mesh.position.distanceTo(pivot)).toBeLessThan(1e-6);
		expect(scene.children).toContain(view.mesh);
		expect(lights()).toBe(5);
		expect(revealed).not.toHaveBeenCalled();
		run(1);
		expect(lights()).toBe(0);
		expect(revealed).toHaveBeenCalledTimes(1);
	});

	it("trocas em sequência reaproveitam o carro de luz e só o veículo atual fica na cena", async () => {
		const lightCar = createLightCar();
		const disposed = vi.fn();
		for (const material of lightCar.materials) material.addEventListener("dispose", disposed);
		const { scene, show, finish, lights, run } = await createView(lightCar);
		void show(bmw);
		await settle();
		const first = scene.getObjectByName("luz")!.parent;
		void show(g63);
		await settle();
		const last = show(bmw);
		await settle();
		expect(scene.children).toContain(first);
		expect(lights()).toBe(5);

		finish.forEach((resolve) => resolve());
		await last;
		await settle();
		run(1.5);
		expect(lights()).toBe(0);
		expect(disposed).not.toHaveBeenCalled();
	});

	it("cobre o modelo já carregado e o devolve pela varredura", async () => {
		const { view, show, finish, lights, run } = await createView(createLightCar());
		const loading = show(bmw);
		await settle();
		finish[0]();
		await loading;
		run(2);
		const model = view.mesh;

		await view.turnToLight();
		run(1);
		expect(lights()).toBe(5);
		expect(view.isComplete).toBe(false);
		view.revealModel();
		run(2);
		expect(lights()).toBe(0);
		expect(view.mesh).toBe(model);
	});

	it("se o modelo completo não vier, o carro de luz fica no lugar da caixa", async () => {
		const { view, show, finish, lights, run } = await createView(createLightCar(), { broken: true });
		const loading = show(bmw);
		await settle();
		finish[0]();
		await loading;
		run(2);
		expect(lights()).toBe(5);
		expect(view.isComplete).toBe(false);
	});

	it("com movimento reduzido, a troca é direta", async () => {
		const { view, show, finish, lights } = await createView(createLightCar());
		view.reducedMotion = true;
		const loading = show(bmw);
		await settle();
		finish[0]();
		await loading;
		expect(lights()).toBe(0);
		expect(view.isComplete).toBe(true);
	});

	it("sem o arquivo, o veículo carrega normalmente", async () => {
		vi.spyOn(console, "warn").mockImplementation(() => {});
		const { scene, view, show, finish, lights } = await createView(createLightCar(true));
		const loading = show(bmw);
		await settle();
		expect(lights()).toBe(0);
		finish[0]();
		await loading;
		expect(scene.children).toContain(view.mesh);
	});
});
