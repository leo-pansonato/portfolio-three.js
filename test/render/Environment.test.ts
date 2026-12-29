import * as THREE from "three";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Environment from "../../src/components/Environment";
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
