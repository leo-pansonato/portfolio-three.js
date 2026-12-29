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

const [bmw, g63] = Object.values(VEHICLE_DEFINITIONS);
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

function createLightCar(fail = false): LightCar {
	const loader = { setMeshoptDecoder: vi.fn(), load: vi.fn() };
	loader.load.mockImplementation((path: string, onLoad: (gltf: object) => void, _p: unknown, onError: () => void) => {
		if (fail) return onError();
		expect(path).toMatch(/\.light\.glb$/);
		const scene = new THREE.Group();
		scene.add(new THREE.Mesh(new THREE.BoxGeometry()), new THREE.LineSegments(new THREE.BufferGeometry()));
		onLoad({ scene });
	});
	return new LightCar(new ModelLoader(loader as never));
}

/** Veículo cujo modelo completo só chega quando `finish` é chamado */
async function createView(lightCar: LightCar) {
	const scene = new THREE.Scene();
	const physics = await RapierPhysicsWorld.create(scene);
	const finish: (() => void)[] = [];
	const manager = new VehicleManager();
	vi.spyOn(manager, "loadVehicle").mockImplementation(async () => {
		await new Promise<void>((resolve) => finish.push(resolve));
		return { body: new THREE.Group(), wheels: Array.from({ length: 4 }, () => new THREE.Group()) };
	});
	const view = new VehicleView(scene, physics, manager, null, lightCar);
	const lights = () => scene.children.filter(LightCar.owns).length;
	const show = (definition: typeof bmw) => {
		view.setVehicle(definition, new VehiclePhysics(physics, definition));
		return view.load();
	};
	return { scene, view, show, finish, lights };
}

describe("LightCar", () => {
	it("ocupa o lugar do veículo até o modelo completo ficar pronto", async () => {
		const { view, show, finish, lights } = await createView(createLightCar());
		const loading = show(bmw);
		await settle();
		expect(lights()).toBe(5);
		expect(LightCar.owns(view.mesh)).toBe(true);
		view.mesh.traverse((child) => expect(child.layers.isEnabled(NIGHT_LAYER)).toBe(true));

		finish[0]();
		await loading;
		expect(lights()).toBe(0);
		expect(LightCar.owns(view.mesh)).toBe(false);
	});

	it("trocas em sequência reaproveitam o carro de luz e só o veículo atual fica na cena", async () => {
		const lightCar = createLightCar();
		const disposed = vi.fn();
		for (const material of lightCar.materials) material.addEventListener("dispose", disposed);
		const { view, show, finish, lights } = await createView(lightCar);
		void show(bmw);
		await settle();
		const first = view.mesh;
		void show(g63);
		await settle();
		const last = show(bmw);
		await settle();
		expect(view.mesh).toBe(first);
		expect(lights()).toBe(5);

		finish.forEach((resolve) => resolve());
		await last;
		await settle();
		expect(lights()).toBe(0);
		expect(disposed).not.toHaveBeenCalled();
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
