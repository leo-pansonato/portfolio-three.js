import * as THREE from "three";
import { describe, expect, it } from "vitest";
import RoadTrack from "../../src/components/tracks/RoadTrack";
import { LandscapeId } from "../../src/data/biomes/biomes";
import { VEHICLE_DEFINITIONS } from "../../src/data/vehicles";
import { HIGHWAY, RoadShape } from "../../src/data/world/roads";
import { createRaycastHit, PhysicsWorld } from "../../src/physics/PhysicsWorld";
import RapierPhysicsWorld from "../../src/physics/RapierPhysicsWorld";
import Ground from "../../src/render/Ground";
import NightStage from "../../src/render/NightStage";
import RoadPath from "../../src/world/road/RoadPath";
import { createSurfaceSample, SurfaceProbe } from "../../src/world/SurfaceProbe";
import { steerToward } from "../support/trackPilot";
import { createVehicleRig, VehicleRig } from "../support/vehicleRig";

function createTrack(physicsWorld: PhysicsWorld, roadSeed = 7, landscape: LandscapeId = "campo", shape?: RoadShape) {
	const scene = new THREE.Scene();
	const ground = new Ground();
	const night = new NightStage(scene);
	const context = { scene, physicsWorld, ground, night, roadSeed, landscape, scenery: null };
	return { scene, ground, night, track: new RoadTrack(context, shape) };
}

/** Monta tudo o que a vista alcança a partir de um ponto da simulação */
function fill(track: RoadTrack, x: number, z: number): void {
	while (track.surface.pending > 0 || track.surface.path.rows === 0) track.follow(x, z);
}

/** Direção para seguir a faixa da direita (−1 a 1), com o carro já no mundo que pode ter andado */
function steerAlong(path: RoadPath, origin: { x: number; z: number }, rig: VehicleRig): { offset: number; x: number } {
	const p = rig.snapshot().position;
	const [x, z] = [p.x + origin.x, p.z + origin.z];
	const row = path.rowAt(x);
	const at = 4 * row;
	const speed = rig.physics.forwardSpeed();
	const lookahead = 8 + 0.5 * speed;
	const ahead = 4 * (row + Math.round(lookahead / 2));
	const lane = 1.9;
	const toX = path.axis[ahead] + lane * path.axis[ahead + 2] - x;
	const toZ = path.axis[ahead + 1] + lane * path.axis[ahead + 3] - z;
	const front = rig.physics.forwardDirection();
	const error = Math.atan2(front.x * toZ - front.z * toX, front.x * toX + front.z * toZ);
	rig.analog.steer = steerToward(error, lookahead, speed);
	return { offset: (x - path.axis[at]) * path.axis[at + 2] + (z - path.axis[at + 1]) * path.axis[at + 3], x };
}

describe("estrada sem fim no mundo físico", () => {
	it("o colisor tem a mesma forma do piso, alguns centímetros abaixo", async () => {
		const physics = await RapierPhysicsWorld.create(new THREE.Scene());
		const { track } = createTrack(physics);
		const path = track.surface.path;
		path.extendTo(1500);
		const row = path.rowAt(1500);
		track.follow(path.axis[4 * row], path.axis[4 * row + 1]);
		const { origin } = track.surface;
		// os colisores novos só entram na consulta depois de um passo
		physics.update(1 / 60);
		const hit = createRaycastHit();
		const ground = createSurfaceSample();
		let steepest = 0;
		for (let i = 0; i < 400; i++) {
			const x = path.axis[4 * row] - origin.x + 61.7 * Math.sin(i * 1.7);
			const z = path.axis[4 * row + 1] - origin.z + 63.3 * Math.cos(i * 2.3);
			expect(track.surface.sample(x, z, 1000, ground)).toBe(true);
			const y = ground.height + 0.3;
			expect(physics.castRayWithNormal({ x, y, z }, { x: 0, y: -1, z: 0 }, 1000, hit)).toBe(true);
			// começou dentro de um guarda-corpo
			if (hit.distance === 0) continue;
			expect(ground.height - hit.point.y).toBeGreaterThan(0);
			expect(ground.height - hit.point.y).toBeLessThan(0.16);
			steepest = Math.max(steepest, 1 - ground.normal.y);
		}
		// sem relevo na amostra, a comparação não diria nada
		expect(steepest).toBeGreaterThan(0.02);
		physics.dispose();
	});

	it("o zero do mundo anda com o carro sem mudar movimento, piso nem desenho", async () => {
		const physics = await RapierPhysicsWorld.create(new THREE.Scene());
		const { scene, track } = createTrack(physics);
		const body = physics.createRigidBody({ type: "dynamic", position: { x: 780, y: 50, z: -20 } });
		const target = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
		physics.addEntity(body, target);
		body.setLinearVelocity({ x: 60, y: 1, z: -3 });
		const before = createSurfaceSample();
		track.surface.follow(780, -20);
		track.surface.sample(780, -20, 1000, before);

		const shift = track.follow(780, -20)!;
		expect(shift).toEqual({ x: 1024, z: 0 });
		expect(body.getPosition({ x: 0, y: 0, z: 0 })).toEqual({ x: 780 - 1024, y: 50, z: -20 });
		expect(body.getLinearVelocity({ x: 0, y: 0, z: 0 })).toEqual({ x: 60, y: 1, z: -3 });
		const after = createSurfaceSample();
		track.surface.sample(780 - 1024, -20, 1000, after);
		expect(after).toEqual(before);
		expect(scene.getObjectByName("estrada")!.position.x).toBe(-1024);
		physics.update(0);
		expect(target.position.x).toBe(780 - 1024);
		expect(track.follow(780 - 1024, -20)).toBeNull();
		physics.dispose();
	});

	it("o que é montado no quadro em que o zero anda fica no lugar certo", async () => {
		const physics = await RapierPhysicsWorld.create(new THREE.Scene());
		const { track } = createTrack(physics);
		track.follow(700, 0);
		// falta quase toda a vista: pedaços novos nascem junto com a mudança do zero
		track.follow(800, 0);
		expect(track.surface.origin.x).toBe(1024);
		fill(track, 800 - 1024, 0);
		physics.update(1 / 60);
		const hit = createRaycastHit();
		const ground = createSurfaceSample();
		for (let i = 0; i < 200; i++) {
			const x = -224 + 600 * Math.sin(i * 1.7) * Math.cos(i * 0.9);
			const z = 600 * Math.cos(i * 2.3) * Math.cos(i * 0.9);
			expect(track.surface.sample(x, z, 1000, ground)).toBe(true);
			expect(physics.castRayWithNormal({ x, y: 500, z }, { x: 0, y: -1, z: 0 }, 1000, hit)).toBe(true);
			expect(Math.abs(ground.height - hit.point.y)).toBeLessThan(1);
		}
		physics.dispose();
	});

	it.each(["bmw_f82", "mercedes_g63"])(
		"%s atravessa ponte e túnel, e a mureta o segura",
		{ timeout: 20000 },
		async (id) => {
			const definition = VEHICLE_DEFINITIONS[id as keyof typeof VEHICLE_DEFINITIONS];
			let track: RoadTrack | null = null;
			const surface: SurfaceProbe = {
				sample: (x, z, maxY, out) => track!.surface.sample(x, z, maxY, out),
				roadDirection: (position, margin, out) => track!.surface.roadDirection(position, margin, out),
			};
			const rig = await createVehicleRig(definition, 1 / 60, 1000, surface, false);
			({ track } = createTrack(rig.physicsWorld));
			const { path, structures, origin } = track.surface;
			for (const kind of ["bridge", "tunnel"] as const) {
				const { from, to } = structures.next(kind, 0);
				const middle = (from + to) >> 1;
				/** Carro na faixa da direita de uma linha, a `speed` m/s, virado `turn` rad para a direita da via */
				const launch = (row: number, speed: number, turn: number) => {
					path.extendRows(row + 200);
					const at = 4 * row;
					const [rightX, rightZ] = [path.axis[at + 2], path.axis[at + 3]];
					const target = {
						x: path.axis[at] + 1.9 * rightX - origin.x,
						z: path.axis[at + 1] + 1.9 * rightZ - origin.z,
					};
					track!.follow(target.x, target.z);
					target.x = path.axis[at] + 1.9 * rightX - origin.x;
					target.z = path.axis[at + 1] + 1.9 * rightZ - origin.z;
					const direction = {
						x: rightZ * Math.cos(turn) + rightX * Math.sin(turn),
						z: -rightX * Math.cos(turn) + rightZ * Math.sin(turn),
					};
					expect(rig.physics.placeOnSurface({ ...target, y: path.height(row) }, direction)).toBe(true);
					rig.physicsWorld.update(1 / 60);
					rig.physics.chassisBody.setLinearVelocity({ x: direction.x * speed, y: 0, z: direction.z * speed });
				};
				const place = () => {
					const p = rig.snapshot().position;
					track!.follow(p.x, p.z);
					const { offset, x } = steerAlong(path, origin, rig);
					return { offset, row: path.rowAt(x), height: p.y };
				};

				launch(from - 30, 30, 0);
				let worst = 0;
				let reached = 0;
				for (let step = 0; step < 1500 && reached < to + 20; step++) {
					const { offset, row, height } = place();
					reached = row;
					expect(Math.abs(offset)).toBeLessThan(6);
					worst = Math.max(worst, Math.abs(height - path.height(row)));
					rig.input.throttle = rig.physics.forwardSpeed() < 30;
					rig.steps(1);
				}
				expect(reached).toBeGreaterThanOrEqual(to + 20);
				// nada no caminho levanta nem derruba o carro
				expect(worst).toBeLessThan(1.4);

				for (const [speed, turn] of [
					[45, 0.35],
					[65, 0.2],
					[20, 1.4],
				]) {
					launch(middle, speed, turn);
					let farthest = 0;
					for (let step = 0; step < 150; step++) {
						const { offset, row, height } = place();
						farthest = Math.max(farthest, Math.abs(offset));
						expect(height).toBeGreaterThan(path.height(Math.min(row, path.rows - 1)) - 1);
						rig.steps(1);
					}
					expect(farthest).toBeLessThan(7.5);
				}
			}
			rig.dispose();
		},
	);

	it.each(Object.entries(VEHICLE_DEFINITIONS))(
		"%s passa por cima de uma duna a 180 km/h: fica leve na crista, sem tirar roda do chão",
		{ timeout: 20000 },
		async (_id, definition) => {
			let track: RoadTrack | null = null;
			const surface: SurfaceProbe = {
				sample: (x, z, maxY, out) => track!.surface.sample(x, z, maxY, out),
				roadDirection: (position, margin, out) => track!.surface.roadDirection(position, margin, out),
			};
			const rig = await createVehicleRig(definition, 1 / 60, 1000, surface, false);
			({ track } = createTrack(rig.physicsWorld, 1, "deserto", HIGHWAY));
			const { path, origin } = track.surface;
			let index = 1;
			while (!path.hills.slot(index)) index++;
			const hill = path.hills.slot(index)!;
			const from = hill.from - 50;
			path.extendRows(hill.to + 500);
			const [x, z, rightX, rightZ] = path.axis.subarray(4 * from, 4 * from + 4);
			track.follow(x - origin.x, z - origin.z);
			const forward = { x: rightZ, z: -rightX };
			const start = { x: x + 1.9 * rightX - origin.x, y: path.height(from), z: z + 1.9 * rightZ - origin.z };
			expect(rig.physics.placeOnSurface(start, forward)).toBe(true);
			rig.physicsWorld.update(1 / 60);
			const speed = 180 / 3.6;
			rig.physics.chassisBody.setLinearVelocity({ x: forward.x * speed, y: 0, z: forward.z * speed });

			const weight = definition.physics.mass * 9.81;
			const { wheels } = rig.physics.suspension;
			let lightest = Infinity;
			let row = from;
			for (let step = 0; step < 1500 && row < hill.to; step++) {
				const p = rig.snapshot().position;
				track.follow(p.x, p.z);
				const { offset, x } = steerAlong(path, origin, rig);
				row = path.rowAt(x);
				expect(Math.abs(offset)).toBeLessThan(HIGHWAY.halfWidth);
				rig.input.throttle = rig.physics.forwardSpeed() < speed;
				rig.steps(1);
				if (row < hill.from) continue;
				expect(wheels.every((wheel) => wheel.inContact)).toBe(true);
				lightest = Math.min(lightest, wheels.reduce((sum, wheel) => sum + wheel.force, 0) / weight);
			}
			expect(row).toBeGreaterThanOrEqual(hill.to);
			expect(lightest).toBeLessThan(0.92);
			expect(lightest).toBeGreaterThan(0.45);
			rig.dispose();
		},
	);

	it("troncos e pedras têm corpo só perto do carro, e nenhum na via", async () => {
		const physics = await RapierPhysicsWorld.create(new THREE.Scene());
		const { track } = createTrack(physics, 7, "floresta");
		fill(track, 0, 0);
		const near = physics.countObjects().colliders;
		const { path } = track.surface;
		const row = path.rowAt(600);
		const [x, z] = [path.axis[4 * row], path.axis[4 * row + 1]];
		for (let step = 1; step <= 20; step++) {
			track.follow((x * step) / 20, (z * step) / 20);
			fill(track, (x * step) / 20, (z * step) / 20);
		}
		physics.update(1 / 60);
		const hit = createRaycastHit();
		const ground = createSurfaceSample();
		let trunks = 0;
		for (let along = -40; along <= 40; along += 1) {
			for (let across = -40; across <= 40; across += 0.25) {
				track.surface.sample(x + along, z + across, 1000, ground);
				physics.castRayWithNormal({ x: x + along, y: 500, z: z + across }, { x: 0, y: -1, z: 0 }, 1000, hit);
				if (hit.point.y < ground.height + 0.1) continue;
				trunks++;
				const near = path.rowAt(x + along);
				const offset = (z + across - path.axis[4 * near + 1]) * path.axis[4 * near + 3];
				expect(Math.abs(offset)).toBeGreaterThan(6);
			}
		}
		expect(trunks).toBeGreaterThan(20);
		// os do começo saíram: o total não cresce com a viagem
		expect(physics.countObjects().colliders).toBeLessThan(near + 400);
		track.dispose();
		expect(physics.countObjects()).toEqual({ bodies: 0, colliders: 0 });
		physics.dispose();
	});

	it("trocar de pista libera corpos e malhas", async () => {
		const physics = await RapierPhysicsWorld.create(new THREE.Scene());
		const { scene, track } = createTrack(physics);
		fill(track, 0, 0);
		// as serras do horizonte são montadas aos poucos, um tanto por quadro
		for (let frame = 0; frame < 40; frame++) track.follow(0, 0);
		await track.ready;
		expect(physics.countObjects().bodies).toBeGreaterThan(100);
		const geometries = new Set<THREE.BufferGeometry>();
		let freed = 0;
		scene.getObjectByName("estrada")!.children.forEach((child) => {
			const { geometry } = child as THREE.Mesh;
			geometries.add(geometry);
			geometry.addEventListener("dispose", () => freed++);
		});
		track.dispose();
		expect(physics.countObjects()).toEqual({ bodies: 0, colliders: 0 });
		expect(scene.getObjectByName("estrada")).toBeUndefined();
		expect(freed).toBe(geometries.size);
		physics.dispose();
	});

	it.each(Object.entries(VEHICLE_DEFINITIONS))(
		"%s: 1,7 km a 90 km/h sem sair da pista nem tirar roda do chão, com o zero andando no caminho",
		async (_id, definition) => {
			// a pista precisa do mundo físico, que o carro cria
			const probe: { track: RoadTrack | null } = { track: null };
			const surface: SurfaceProbe = {
				sample: (x, z, maxY, out) => probe.track!.surface.sample(x, z, maxY, out),
				roadDirection: (position, margin, out) => probe.track!.surface.roadDirection(position, margin, out),
			};
			const rig = await createVehicleRig(definition, 1 / 60, 1000, surface, false);
			const track = (probe.track = createTrack(rig.physicsWorld).track);
			const { path, origin } = track.surface;
			rig.physics.placeOnSurface({ x: 0, y: 1, z: 3 }, { x: 1, z: 0 });
			let shifts = 0;
			let farthest = 0;
			let airborne = 0;
			let x = 0;
			let highest = 0;
			for (let step = -60; step < 6000 && x < 1700; step++) {
				const p = rig.snapshot().position;
				const shift = track.follow(p.x, p.z);
				if (shift) shifts++;
				const drive = steerAlong(path, origin, rig);
				x = drive.x;
				farthest = Math.max(farthest, Math.abs(drive.offset));
				highest = Math.max(highest, Math.abs(p.y));
				rig.input.throttle = rig.physics.forwardSpeed() < 25;
				rig.steps(1);
				// no primeiro segundo o carro ainda assenta
				if (step >= 0 && rig.physics.telemetry.wheels.some((wheel) => !wheel.inContact)) airborne++;
			}
			expect(x).toBeGreaterThanOrEqual(1700);
			expect(shifts).toBeGreaterThan(0);
			expect(farthest).toBeLessThan(4);
			expect(airborne).toBe(0);
			expect(highest).toBeGreaterThan(5);
			rig.dispose();
		},
		30000,
	);
});
