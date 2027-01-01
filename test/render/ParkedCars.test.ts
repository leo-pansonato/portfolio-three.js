import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { VEHICLE_DEFINITIONS } from "../../src/data/vehicles";
import RapierPhysicsWorld from "../../src/physics/RapierPhysicsWorld";
import ParkedCars from "../../src/render/garage/ParkedCars";

const definition = VEHICLE_DEFINITIONS.bmw_f82;
const BAYS = [5.8, 0, -5.8];
const flush = () => new Promise((resolve) => setTimeout(resolve));

async function setup(isFallback = false) {
	const scene = new THREE.Scene();
	const physics = await RapierPhysicsWorld.create(scene);
	const mesh = () => new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
	const manager = {
		loadVehicle: vi.fn(async () => ({ body: mesh(), wheels: [mesh(), mesh(), mesh(), mesh()], isFallback })),
		releaseObjects: vi.fn((objects: THREE.Object3D[]) => objects.forEach((object) => object.removeFromParent())),
	};
	let start!: () => void;
	const turn = new Promise<void>((resolve) => (start = resolve));
	const parked = new ParkedCars(scene, physics, manager as never, turn, async () => {}, BAYS);
	const hitAt = (z: number) => physics.castRay({ x: 10, y: 0.6, z }, { x: -1, y: 0, z: 0 }, 20) !== null;
	return { scene, physics, manager, parked, start, hitAt };
}

describe("ParkedCars", () => {
	it("o corpo do carro fica na vaga dele, mesmo antes de o modelo carregar", async () => {
		const { physics, parked, hitAt } = await setup();
		parked.set([{ id: "a", definition }, null, null]);
		parked.setSolid(0, true);
		physics.update(1 / 60);
		expect([hitAt(BAYS[0]), hitAt(BAYS[1])]).toEqual([true, false]);
		parked.dispose();
		physics.dispose();
	});

	it("só carrega na vez dele, e sair antes disso não deixa nada na cena nem no mundo físico", async () => {
		const { scene, physics, manager, parked, start } = await setup();
		const before = physics.countObjects();
		parked.set([{ id: "a", definition }, null, null]);
		parked.show(0, true);
		parked.setSolid(0, true);
		await flush();
		expect(manager.loadVehicle).not.toHaveBeenCalled();
		start();
		await flush();
		expect(scene.children).toHaveLength(5);
		expect(parked.isLoaded(0)).toBe(true);
		// a sombra só é remontada quando a lista de objetos muda
		const { objects } = parked.at(0)!;
		expect(objects).toHaveLength(5);
		expect(parked.at(0)!.objects).toBe(objects);
		parked.dispose();
		expect(scene.children).toHaveLength(0);
		expect(physics.countObjects()).toEqual(before);
		physics.dispose();
	});

	it("a caixa no lugar de um modelo que falhou aparece, mas não conta como carregada", async () => {
		const { physics, parked, start } = await setup(true);
		parked.set([{ id: "a", definition }, null, null]);
		parked.show(0, true);
		start();
		await flush();
		expect(parked.at(0)).not.toBeNull();
		expect(parked.isLoaded(0)).toBe(false);
		parked.dispose();
		physics.dispose();
	});
});
