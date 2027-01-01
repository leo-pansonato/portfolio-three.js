import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { HIGHWAY } from "../../src/data/world/roads";
import Traffic from "../../src/game/traffic/Traffic";
import { LANE_WIDTH } from "../../src/data/world/roads";
import TrafficFlow from "../../src/game/traffic/TrafficFlow";
import RapierPhysicsWorld from "../../src/physics/RapierPhysicsWorld";
import RoadPath from "../../src/world/road/RoadPath";
import { createRoadPose, locateOnRoad, placeOnRoad } from "../../src/world/road/roadPlace";
import RoadWorld from "../../src/world/RoadWorld";
import Relief from "../../src/world/terrain/Relief";
import { TRAFFIC_DETAILS, TRAFFIC_FADE } from "../../src/render/trafficMaterial";

const DT = 1 / 60;

/** Menor espaço entre para-choques na mesma faixa (m) */
function closest(flow: TrafficFlow): number {
	let gap = Infinity;
	for (const a of flow.cars)
		for (const b of flow.cars)
			if (a !== b && a.active && b.active && Math.abs(a.offset - b.offset) < 1.7)
				gap = Math.min(gap, Math.abs(a.along - b.along) - 4.6);
	return gap;
}

describe("lugar na via", () => {
	it("localizar desfaz posicionar, em curva, rampa e de lado", () => {
		const path = new RoadPath(7, new Relief(7), HIGHWAY);
		const pose = createRoadPose();
		const place = { along: 0, offset: 0 };
		for (let along = 100; along < 12000; along += 173.3) {
			for (const offset of [-7, 0, 5.6]) {
				placeOnRoad(path, along, offset, pose);
				locateOnRoad(path, pose.position.x, pose.position.z, place);
				expect(Math.abs(place.along - along)).toBeLessThan(0.05);
				expect(Math.abs(place.offset - offset)).toBeLessThan(0.02);
			}
		}
	});
});

describe("fluxo do trânsito", () => {
	it.each([
		["ultrapassando a 200 km/h", 55],
		["parado na faixa da direita", 0],
		["junto com o trânsito", 27],
	])("com o jogador %s, ninguém bate e a rodovia segue cheia", (_, speed) => {
		const flow = new TrafficFlow(28, 4, 5);
		// entre as faixas quando corre: um carro de verdade não ocuparia o mesmo lugar que outro
		const driver = { along: 1000, offset: speed > 40 ? 9 : 5.6, speed };
		flow.reset(driver);
		let fewest = Infinity;
		let ahead = 0;
		for (let step = 0; step < 120 / DT; step++) {
			driver.along += speed * DT;
			flow.step(DT, driver);
			if (step % 30) continue;
			expect(closest(flow)).toBeGreaterThan(1);
			if (step * DT < 10) continue;
			fewest = Math.min(fewest, flow.cars.filter((car) => car.active).length);
			ahead += flow.cars.filter((car) => car.active && car.along > driver.along).length / (110 / (30 * DT));
		}
		expect(fewest).toBeGreaterThan(19);
		expect(ahead).toBeGreaterThan(speed > 40 ? 16 : 8);
	});

	it("quem entra à frente ainda não é desenhado: nenhum carro surge do nada", () => {
		const flow = new TrafficFlow(40, 4, 5);
		const driver = { along: 1000, offset: 9, speed: 60 };
		flow.reset(driver);
		const [, , , gone] = TRAFFIC_FADE.mini;
		for (let step = 0; step < 60 / DT; step++) {
			const absent = flow.cars.filter((car) => !car.active);
			driver.along += driver.speed * DT;
			flow.step(DT, driver);
			for (const car of absent)
				if (car.active && car.along > driver.along) expect(car.along - driver.along).toBeGreaterThan(gone + 20);
		}
	});

	it("a mesma semente dá o mesmo trânsito; outra dá outro", () => {
		const run = (seed: number) => {
			const flow = new TrafficFlow(20, 4, seed);
			const driver = { along: 500, offset: 0, speed: 50 };
			flow.reset(driver);
			for (let step = 0; step < 1800; step++) {
				driver.along += 50 * DT;
				flow.step(DT, driver);
			}
			return flow.cars.map(({ along, offset }) => [along, offset]);
		};
		expect(run(3)).toEqual(run(3));
		expect(run(4)).not.toEqual(run(3));
	});

	it("há pares com passagem no meio e pares sem", () => {
		const flow = new TrafficFlow(400, 4, 1);
		const offsets: { lane: number; offset: number }[] = [];
		const driver = { along: 5000, offset: 0, speed: 55 };
		for (let i = 0; i < 40; i++) {
			flow.reset({ ...driver, along: 5000 * (i + 1) });
			offsets.push(...flow.cars.filter((car) => car.active && car.lane < 2));
		}
		const [left, right] = [0, 1].map((lane) => offsets.filter((car) => car.lane === lane).map((car) => car.offset));
		const gaps = left.slice(0, 200).map((offset, i) => right[i] - offset - 1.8);
		expect(Math.min(...gaps)).toBeLessThan(1.6);
		expect(Math.max(...gaps)).toBeGreaterThan(2.4);
		expect(Math.max(...gaps)).toBeLessThanOrEqual(LANE_WIDTH);
	});
});

describe("trânsito no mundo físico", () => {
	it("anda sobre a pista e, atingido, é jogado e solta a faixa", async () => {
		const physics = await RapierPhysicsWorld.create(new THREE.Scene());
		const world = new RoadWorld(3, { add: () => {}, remove: () => {} }, HIGHWAY);
		world.follow(0, 0);
		const player = physics.createRigidBody({ type: "dynamic", position: { x: 0, y: 0.7, z: 3 } });
		physics.createCollider(
			{ shape: "box", halfExtents: { x: 2.3, y: 0.6, z: 0.9 }, density: 160, contactForceThreshold: 150 },
			player,
		);
		const traffic = new Traffic(physics, world, 30, 3, () => player);
		const pose = createRoadPose();
		for (let step = 0; step < 120; step++) {
			player.setPosition({ x: 0, y: 0.7, z: 3 });
			physics.update(DT);
			expect(traffic.collectHits()).toBe(0);
		}
		traffic.flow.cars.forEach((car, i) => {
			if (!car.active) return;
			placeOnRoad(world.path, car.along, car.offset, pose);
			const { position } = traffic.poseOf(i);
			const { x, z } = world.origin;
			expect(Math.hypot(position.x + x - pose.position.x, position.z + z - pose.position.z)).toBeLessThan(0.1);
			expect(position.y - pose.position.y).toBeGreaterThan(0.6);
			expect(position.y - pose.position.y).toBeLessThan(0.9);
		});

		const target = traffic.flow.cars.findIndex((car) => car.active && car.along > traffic.driver.along + 60);
		const { position, quaternion } = traffic.poseOf(target);
		const back = new THREE.Vector3(-7, 0, 0).applyQuaternion(quaternion).add(position);
		player.setPosition(back);
		player.setRotation(quaternion);
		player.setLinearVelocity(new THREE.Vector3(60, 0, 0).applyQuaternion(quaternion));
		const before = traffic.flow.cars[target].speed;
		let impulse = 0;
		for (let step = 0; step < 30; step++) {
			physics.update(DT);
			impulse += traffic.collectHits();
		}
		expect(impulse).toBeGreaterThan(1000);
		expect(traffic.flow.cars[target].loose).toBe(true);
		expect(traffic.flow.cars[target].speed).toBeGreaterThan(before + 5);
		traffic.dispose();
		expect(physics.countObjects().bodies).toBe(1);
		physics.dispose();
	});
});

describe("níveis de detalhe do trânsito", () => {
	it("cada um surge exatamente onde o anterior some", () => {
		for (let i = 1; i < TRAFFIC_DETAILS.length; i++) {
			const [, , fading, gone] = TRAFFIC_FADE[TRAFFIC_DETAILS[i - 1]];
			const [starts, shown] = TRAFFIC_FADE[TRAFFIC_DETAILS[i]];
			expect([starts, shown]).toEqual([fading, gone]);
		}
	});
});
