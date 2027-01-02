import * as THREE from "three";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Environment from "../../src/components/Environment";
import { BIOMES } from "../../src/data/biomes/biomes";
import { SKIES } from "../../src/data/biomes/skies";
import type Ground from "../../src/render/Ground";
import GroundTextures, { TextureDetail } from "../../src/render/GroundTextures";
import NightStage from "../../src/render/NightStage";
import { horizon } from "../../src/render/haze";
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

	it("dispose remove estrada, céu e corpos e libera geometrias, materiais e texturas", async () => {
		const scene = new THREE.Scene();
		const physics = await RapierPhysicsWorld.create(scene);
		const before = physics.countObjects();
		const environment = new Environment(scene, physics, null, null, {
			trackId: "estrada",
			roadSeed: 1,
			landscape: "campo",
		});
		for (let i = 0; i < 200 && !scene.getObjectByName("road"); i++) environment.follow({ x: 0, y: 0, z: 0 });
		await wait(10);

		const resources = collectGpuResources(scene.children);
		// sem o céu de verdade, o horizonte dos fios é o cinza comum a todos, que nunca é liberado
		resources.delete(horizon.value);
		const disposed = trackDisposal(resources);
		expect(scene.getObjectByName("sky")).toBeDefined();
		expect([...resources].filter((resource) => resource instanceof THREE.Texture)).toHaveLength(2);
		expect(scene.getObjectByName("road")).toBeDefined();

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
		const garage = count();
		const direction = { x: 0, z: 0 };
		expect(surface.roadDirection!({ x: 0, y: 1, z: 0.5 }, 1, direction)).toBe(false);

		environment.setPlace({ trackId: "estrada", roadSeed: 1, landscape: "campo" });
		for (let i = 0; i < 200 && !scene.getObjectByName("road"); i++) environment.follow({ x: 0, y: 0, z: 0 });
		expect(scene.getObjectByName("road")).toBeDefined();
		const disposed = trackDisposal(
			[...collectGpuResources([scene.getObjectByName("road")!])].filter(
				(resource) => resource instanceof THREE.BufferGeometry,
			),
		);
		expect(surface.roadDirection!({ x: 0, y: 1, z: 0.5 }, 1, direction)).toBe(true);
		expect(direction.x).toBeCloseTo(1, 3);

		environment.setPlace({ trackId: "garagem", roadSeed: 1, landscape: "campo" });
		expect(scene.getObjectByName("road")).toBeUndefined();
		expect(disposed.size).toBe(1);
		expect(count()).toEqual(garage);
		environment.dispose();
		night.dispose();
		physics.dispose();
	});

	it("a luz da fumaça e da poeira acompanha o céu do lugar", async () => {
		const scene = new THREE.Scene();
		const physics = await RapierPhysicsWorld.create(scene);
		const environment = new Environment(scene, physics);
		await wait(10);
		expect(airLight.sky.toArray()).toEqual(SKIES.garagem.air);
		expect(airLight.sun.toArray()).toEqual([0, 0, 0]);
		environment.setPlace({ trackId: "estrada", roadSeed: 1, landscape: "deserto" });
		await wait(30);
		environment.follow({ x: 0, y: 0, z: 0 });
		expect(airLight.sky.toArray()).toEqual(SKIES[BIOMES.deserto.sky].air);
		environment.dispose();
		physics.dispose();
	});

	it("na garagem, o piso de fora só é baixado ao sair ou ao ir para outro lugar, uma vez", async () => {
		const physics = await RapierPhysicsWorld.create(new THREE.Scene());
		const garage = { trackId: "garagem", roadSeed: 1, landscape: "campo" } as const;
		const environment = new Environment(new THREE.Scene(), physics, null, null, garage);
		const load = vi.spyOn(environment as unknown as { loadGround(): Promise<boolean> }, "loadGround");
		await environment.ready;
		await wait(10);
		expect(load).not.toHaveBeenCalled();
		const leaving = environment.prepareOutside();
		environment.setPlace({ ...garage, trackId: "rodovia" });
		expect(environment.prepareOutside()).toBe(leaving);
		await leaving;
		expect(load).toHaveBeenCalledTimes(1);
		environment.dispose();
		physics.dispose();
	});

	describe("texturas do piso", () => {
		const LOW = { maxSize: 512, anisotropy: 1 };
		const HIGH = { maxSize: 2048, anisotropy: 16 };

		/** Ambiente na garagem, com as texturas do piso vindo de `files` */
		async function createGround(files: (detail: TextureDetail) => Promise<GroundTextures>) {
			const physics = await RapierPhysicsWorld.create(new THREE.Scene());
			const place = { trackId: "garagem", roadSeed: 1, landscape: "campo" } as const;
			const environment = new Environment(new THREE.Scene(), physics, null, null, place);
			await environment.ready;
			const prepare = vi.fn(async () => {});
			Object.assign(environment, { renderer: {}, detail: { textures: LOW }, drawing: { prepare } });
			const load = vi
				.spyOn(GroundTextures, "load")
				.mockImplementation((_path, _renderer, detail) => files(detail));
			const { ground } = environment as unknown as { ground: Ground };
			const applied = vi.spyOn(ground, "setTextures").mockImplementation(() => {});
			return { environment, load, applied, prepare };
		}

		it("se a qualidade muda durante o download, baixa de novo antes de dar o piso por pronto", async () => {
			const dispose = vi.fn();
			const textures = (detail: TextureDetail) => ({ detail, dispose }) as unknown as GroundTextures;
			const { environment, applied } = await createGround(async (detail) => {
				await wait(5);
				return textures(detail);
			});
			const ready = environment.prepareOutside();
			Object.assign(environment, { detail: { textures: HIGH } });
			expect(await ready).toBe(true);
			expect(dispose).toHaveBeenCalledTimes(1);
			expect(applied.mock.calls).toEqual([[textures(HIGH)]]);
		});

		it("se não vêm, os shaders de cor lisa são compilados antes de o piso ser dado por pronto", async () => {
			vi.spyOn(console, "error").mockImplementation(() => {});
			vi.spyOn(console, "warn").mockImplementation(() => {});
			const { environment, prepare } = await createGround(() => Promise.reject(new Error("sem rede")));
			expect(await environment.prepareOutside()).toBe(false);
			expect(prepare).toHaveBeenCalledWith(environment.groundSamples);
		});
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
