import * as THREE from "three";
import { describe, expect, it } from "vitest";
import GarageTrack from "../../src/components/tracks/GarageTrack";
import { STOCK_BUILD } from "../../src/data/vehicles/build";
import { VEHICLE_DEFINITIONS } from "../../src/data/vehicles";
import { uniformParts } from "../../src/data/vehicles/parts";
import garage from "../../src/data/world/garage.json";
import { buildVehicle } from "../../src/game/garage/buildVehicle";
import { restHeight } from "../../src/render/garage/ParkedCars";
import Ground from "../../src/render/Ground";
import { createVehicleRig } from "../support/vehicleRig";

describe.each(Object.keys(VEHICLE_DEFINITIONS))("garagem com %s", (id) => {
	it.each([0, 3] as const)("o carro exposto fica na altura do carro parado (peças %i)", async (level) => {
		const definition = buildVehicle(VEHICLE_DEFINITIONS[id], { ...STOCK_BUILD, parts: uniformParts(level) });
		const rig = await createVehicleRig(definition);
		rig.input.handbrake = true;
		rig.steps(180);
		expect(Math.abs(rig.snapshot().position.y - restHeight(definition))).toBeLessThan(0.01);
		rig.dispose();
	});

	it("o portão fechado segura o carro; aberto, ele sai, e nada sobra no mundo físico", async () => {
		const rig = await createVehicleRig(VEHICLE_DEFINITIONS[id]);
		const before = rig.physicsWorld.countObjects();
		const scene = new THREE.Scene();
		const track = new GarageTrack({
			scene,
			physicsWorld: rig.physicsWorld,
			ground: new Ground(),
			night: null,
			scenery: null,
		} as never);
		const bay = 2;
		const start = { x: 0, y: 0, z: garage.bays[bay] };
		rig.physics.placeOnSurface(start, { x: 1, z: 0 });
		rig.steps(60);
		rig.input.throttle = true;
		rig.steps(240);
		expect(rig.snapshot().position.x).toBeLessThan(garage.room.x[1]);

		rig.physics.placeOnSurface(start, { x: 1, z: 0 });
		track.openGate(bay);
		rig.steps(240);
		expect(rig.snapshot().position.x).toBeGreaterThan(garage.room.x[1] + 3);

		track.dispose();
		expect(rig.physicsWorld.countObjects()).toEqual(before);
		rig.dispose();
	});
});
