import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import Player from "../../src/components/Player";
import { VEHICLE_DEFINITIONS } from "../../src/data/vehicles";
import { STOCK_BUILD, VehicleBuild } from "../../src/data/vehicles/build";
import { uniformParts } from "../../src/data/vehicles/parts";
import { withParts } from "../support/builds";
import FlatSurface from "../../src/world/FlatSurface";
import { SurfaceProbe } from "../../src/world/SurfaceProbe";
import { gearRatio } from "../../src/vehicle/GearSelector";
import { createVehicleSettings } from "../../src/vehicle/VehicleSettings";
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

async function createPlayer(surface: SurfaceProbe = NO_SURFACE, buildOf?: (id: string) => VehicleBuild) {
	const scene = new THREE.Scene();
	const physics = await RapierPhysicsWorld.create(scene);
	const player = new Player(scene, new ScriptedInput(), physics, surface, null, null, undefined, buildOf);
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

	it("peças novas entram com o carro no lugar em que está; as mesmas não o remontam", async () => {
		let build = STOCK_BUILD;
		const { player } = await createPlayer(new FlatSurface(1000), () => build);
		const place = () => player.physics.chassisBody.getPosition(new THREE.Vector3());
		player.physics.placeOnSurface({ x: 40, y: 0, z: -7 }, { x: 0, z: 1 });
		const before = player.physics;
		player.refit();
		expect(player.physics).toBe(before);

		const stockMass = player.getDefinition().physics.mass;
		build = withParts(uniformParts(3));
		player.refit();
		expect(player.getDefinition().physics.mass).toBeLessThan(stockMass);
		expect([place().x, place().z]).toEqual([40, -7]);
		expect(player.physics.forwardDirection().z).toBeCloseTo(1, 6);
	});

	it("o semiautomático escolhido vale ao voltar para o carro, e os pedidos chegam ao câmbio", async () => {
		const { physics, player } = await createPlayer();
		await player.changeVehicle("mercedes_g63");
		player.setSettings("bmw_f82", { ...createVehicleSettings(), transmission: "manual" });
		await player.changeVehicle("bmw_f82");
		const { powertrain, physics: body } = player.getDefinition();
		// entre o giro de troca, em que o automático subiria, e o corte
		const rpm = (powertrain.upshiftRpm + powertrain.revLimitRpm) / 2;
		const speed = (rpm * Math.PI * body.wheelRadius) / (30 * gearRatio(powertrain, 1));
		const zero = { x: 0, y: 0, z: 0 };
		player.physics.restoreChassisState({
			position: { x: 0, y: 50, z: 0 },
			rotation: { ...zero, w: 1 },
			linearVelocity: { x: speed, y: 0, z: 0 },
			angularVelocity: zero,
		});
		const gearAfter = (steps: number) => {
			for (let i = 0; i < steps; i++) physics.update(1 / 60);
			return player.getTelemetry().gear;
		};
		expect(gearAfter(10)).toBe(1);
		player.shiftGear(1);
		expect(gearAfter(10)).toBe(2);
		player.shiftGear(-1);
		expect(gearAfter(3)).toBe(2);
		expect(player.refusedShifts).toBe(1);

		player.setSettings("bmw_f82", createVehicleSettings());
		player.physics.restoreChassisState({
			position: { x: 0, y: 50, z: 0 },
			rotation: { ...zero, w: 1 },
			linearVelocity: { x: speed * 2, y: 0, z: 0 },
			angularVelocity: zero,
		});
		expect(gearAfter(30)).toBeGreaterThan(2);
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
		// chassi, 4 rodas, marcas de pneu, fumaça e faíscas
		expect(scene.children.length).toBe(8);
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
