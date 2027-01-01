import * as THREE from "three";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Environment from "../../src/components/Environment";
import { SKIES } from "../../src/data/biomes/skies";
import NightStage from "../../src/render/NightStage";
import { airLight } from "../../src/render/sunDirection";
import RapierPhysicsWorld from "../../src/physics/RapierPhysicsWorld";
import { collectGpuResources, GpuResource } from "../../src/render/disposeObjects";

const sky = { delayMs: 0, closed: 0 };

function mockSkyFiles(): void {
	vi.spyOn(THREE.ImageBitmapLoader.prototype, "loadAsync").mockImplementation(async () => {
		await wait(sky.delayMs);
		return { width: 4, height: 2, close: () => sky.closed++ } as unknown as ImageBitmap;
	});
	vi.spyOn(THREE.FileLoader.prototype, "loadAsync").mockResolvedValue({ minStops: -5, maxStops: 7 } as never);
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function trackDisposal(resources: Iterable<GpuResource>): Set<GpuResource> {
	const disposed = new Set<GpuResource>();
	for (const resource of resources) resource.addEventListener("dispose", () => disposed.add(resource));
	return disposed;
}

describe("Environment", () => {
	beforeEach(() => {
		sky.delayMs = 0;
		sky.closed = 0;
		mockSkyFiles();
	});

	it("dispose remove plano, caixas, céu e corpos e libera geometrias, materiais e texturas", async () => {
		const scene = new THREE.Scene();
		const physics = await RapierPhysicsWorld.create(scene);
		const before = physics.countObjects();
		const environment = new Environment(scene, physics);
		await wait(10);

		const resources = collectGpuResources(scene.children);
		const disposed = trackDisposal(resources);
		expect(scene.getObjectByName("sky")).toBeDefined();
		expect([...resources].filter((resource) => resource instanceof THREE.Texture)).toHaveLength(2);
		expect(scene.children).toHaveLength(5);

		environment.dispose();

		expect(scene.children).toHaveLength(0);
		expect(physics.countObjects()).toEqual(before);
		expect(disposed).toEqual(resources);
		expect(sky.closed).toBe(2);
		expect(scene.environment).toBeNull();
		physics.dispose();
	});

	it("trocar de pista não deixa nada da anterior, e a referência ao piso passa a ser a da nova", async () => {
		const scene = new THREE.Scene();
		const physics = await RapierPhysicsWorld.create(scene);
		const night = new NightStage(scene);
		const environment = new Environment(scene, physics, null, night);
		const { surface } = environment;
		await wait(10);
		const count = () => {
			let objects = 0;
			scene.traverse(() => objects++);
			return { objects, ...physics.countObjects() };
		};
		const yard = count();
		const boxes = scene.children.filter((child) => child.children.length > 0 && child.name === "");
		const disposed = trackDisposal(collectGpuResources(boxes));
		const direction = { x: 0, z: 0 };
		expect(surface.roadDirection!({ x: 0, y: 1, z: 0.5 }, 1, direction)).toBe(false);

		environment.placeBarrier(new THREE.Vector3(20, 0, 0), new THREE.Quaternion());
		environment.setPlace({ trackId: "prova", roadSeed: 1, landscape: "campo" });
		expect(scene.getObjectByName("road")).toBeDefined();
		expect(surface.roadDirection!({ x: 0, y: 1, z: 0.5 }, 1, direction)).toBe(true);
		expect(direction.x).toBeCloseTo(1, 3);
		// as caixas foram liberadas; o material da madrugada, compartilhado, não
		expect([...disposed].filter((resource) => resource instanceof THREE.Material)).toHaveLength(boxes.length);

		environment.setPlace({ trackId: "patio", roadSeed: 1, landscape: "campo" });
		expect(scene.getObjectByName("road")).toBeUndefined();
		expect(count()).toEqual(yard);
		environment.dispose();
		night.dispose();
		physics.dispose();
	});

	it("a luz da fumaça e da poeira acompanha o céu do lugar", async () => {
		const scene = new THREE.Scene();
		const physics = await RapierPhysicsWorld.create(scene);
		const environment = new Environment(scene, physics);
		await wait(10);
		expect(airLight.sky.toArray()).toEqual(SKIES.amanhecer.air);
		environment.setPlace({ trackId: "garagem", roadSeed: 1, landscape: "campo" });
		await wait(30);
		environment.follow({ x: 0, y: 0, z: 0 });
		expect(airLight.sky.toArray()).toEqual(SKIES.garagem.air);
		expect(airLight.sun.toArray()).toEqual([0, 0, 0]);
		environment.dispose();
		physics.dispose();
	});

	it("céu que chega depois do dispose é liberado e não entra na cena", async () => {
		sky.delayMs = 10;
		const scene = new THREE.Scene();
		const physics = await RapierPhysicsWorld.create(scene);
		const environment = new Environment(scene, physics);

		environment.dispose();
		await wait(30);

		expect(sky.closed).toBe(2);
		expect(scene.children).toHaveLength(0);
		expect(scene.environment).toBeNull();
		physics.dispose();
	});
});
