import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import Player from "../../src/components/Player";
import { VEHICLE_DEFINITIONS } from "../../src/data/vehicles";
import RapierPhysicsWorld from "../../src/physics/RapierPhysicsWorld";
import { ScriptedInput } from "../support/sim";
import { NO_SURFACE } from "../support/surface";

const loadDelayMs: Record<string, number> = {};

vi.mock("../../src/loaders/ModelLoader", () => ({
	default: class {
		async loadModel(path: string): Promise<null> {
			const delay = Object.entries(loadDelayMs).find(([key]) => path.includes(key))?.[1] ?? 0;
			await new Promise((resolve) => setTimeout(resolve, delay));
			return null;
		}
		releaseModel(): void {}
		isCached(): boolean {
			return false;
		}
		clearCache(): void {}
	},
}));

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function createPlayer() {
	const scene = new THREE.Scene();
	const physics = await RapierPhysicsWorld.create(scene);
	const player = new Player(scene, new ScriptedInput(), physics, NO_SURFACE);
	return { scene, physics, player };
}

describe("ciclo de vida do veículo", () => {
	it("trocar de veículo não acumula objetos no mundo físico, na cena nem na GPU", async () => {
		const { scene, physics, player } = await createPlayer();
		await wait(5);

		const counts = () => ({ ...physics.countObjects(), sceneObjects: scene.children.length });
		const initial = counts();
		const disposeSpy = vi.spyOn(THREE.BufferGeometry.prototype, "dispose");

		for (let i = 0; i < 20; i++) {
			await player.changeVehicle(i % 2 === 0 ? "mercedes_g63" : "bmw_f82");
			physics.update(1 / 60);
		}

		expect(counts()).toEqual(initial);
		// cada troca descarta o placeholder e o modelo anterior (chassi + rodas)
		expect(disposeSpy.mock.calls.length).toBeGreaterThanOrEqual(20 * 2);
		disposeSpy.mockRestore();
	});

	it("um carregamento antigo que termina depois não substitui o veículo atual", async () => {
		loadDelayMs["bmw_m4_f82"] = 30;
		const { scene, player } = await createPlayer();

		await player.changeVehicle("mercedes_g63");
		await wait(60);
		delete loadDelayMs["bmw_m4_f82"];

		const vehicleMeshes = scene.children.filter((child) => child === player.mesh);
		expect(vehicleMeshes).toHaveLength(1);
		expect((player as any).currentVehicleId).toBe("mercedes_g63");
		const wheelRadii = scene.children
			.filter(
				(child): child is THREE.Mesh =>
					child instanceof THREE.Mesh && child.geometry instanceof THREE.CylinderGeometry,
			)
			.map((wheel) => (wheel.geometry as THREE.CylinderGeometry).parameters.radiusTop);
		// raio da roda do G63 em m (o BMW usa 0.33)
		expect(wheelRadii).toEqual([0.38, 0.38, 0.38, 0.38]);
		// chassi + 4 rodas do veículo atual
		// chassi, 4 rodas, marcas de pneu e fumaça
		expect(scene.children.length).toBe(7);
	});
});

describe("estado de runtime do veículo", () => {
	it("trocar de veículo zera o volante", async () => {
		const scene = new THREE.Scene();
		const physics = await RapierPhysicsWorld.create(scene);
		const input = new ScriptedInput();
		const player = new Player(scene, input, physics, NO_SURFACE);
		await wait(5);

		input.state.left = true;
		for (let i = 0; i < 30; i++) physics.update(1 / 60);
		expect((player as any).state.steeringAngle).not.toBe(0);
		await player.changeVehicle("mercedes_g63");
		await player.changeVehicle("bmw_f82");

		expect((player as any).state.steeringAngle).toBe(0);
	});

	it("definições do catálogo são imutáveis e não guardam estado", () => {
		for (const definition of Object.values(VEHICLE_DEFINITIONS)) {
			expect(Object.isFrozen(definition.configs)).toBe(true);
			expect(Object.isFrozen(definition.wheels.adjustments[0].position)).toBe(true);
			expect(definition.configs).not.toHaveProperty("currentSteering");
		}
	});
});
