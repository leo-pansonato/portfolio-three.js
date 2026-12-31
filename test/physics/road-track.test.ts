import * as THREE from "three";
import { describe, expect, it } from "vitest";
import RoadTrack from "../../src/components/tracks/RoadTrack";
import { VEHICLE_DEFINITIONS } from "../../src/data/vehicles";
import { createRaycastHit, PhysicsWorld } from "../../src/physics/PhysicsWorld";
import RapierPhysicsWorld from "../../src/physics/RapierPhysicsWorld";
import Ground from "../../src/render/Ground";
import NightStage from "../../src/render/NightStage";
import RoadPath from "../../src/world/road/RoadPath";
import { createSurfaceSample, SurfaceProbe } from "../../src/world/SurfaceProbe";
import { steerToward } from "../support/trackPilot";
import { createVehicleRig, VehicleRig } from "../support/vehicleRig";

function createTrack(physicsWorld: PhysicsWorld, roadSeed = 7) {
	const scene = new THREE.Scene();
	const ground = new Ground();
	const night = new NightStage(scene);
	return { scene, ground, night, track: new RoadTrack({ scene, physicsWorld, ground, night, roadSeed }) };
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
			expect(physics.castRayWithNormal({ x, y: 500, z }, { x: 0, y: -1, z: 0 }, 1000, hit)).toBe(true);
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
		physics.shiftOrigin(shift.x, shift.z);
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

	it("trocar de pista libera corpos e malhas", async () => {
		const physics = await RapierPhysicsWorld.create(new THREE.Scene());
		const { scene, track } = createTrack(physics);
		fill(track, 0, 0);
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
				roadDirection: (x, z, margin, out) => probe.track!.surface.roadDirection(x, z, margin, out),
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
				if (shift) {
					rig.physicsWorld.shiftOrigin(shift.x, shift.z);
					shifts++;
				}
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
