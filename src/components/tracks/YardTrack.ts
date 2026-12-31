import * as THREE from "three";
import { PhysicsBody } from "../../physics/PhysicsWorld";
import { disposeObjects } from "../../render/disposeObjects";
import { GROUND } from "../../render/Ground";
import FlatSurface from "../../world/FlatSurface";
import { createPlaneBody, Track, TrackContext } from "./Track";

/** Lado (m), densidade (kg/m³; 5 kg cada, leves para o carro empurrar) e lugares das caixas */
const BOX_SIZE = 3;
const BOX_DENSITY = 5 / BOX_SIZE ** 3;
const BOX_POSITIONS = [
	{ x: 5, y: 3, z: 5 },
	{ x: -5, y: 3, z: 8 },
	{ x: 8, y: 3, z: -5 },
];

/** Pátio plano com pista pintada e caixas soltas */
export default class YardTrack implements Track {
	readonly surface = new FlatSurface(GROUND.size / 2);
	private readonly boxes: THREE.Mesh[] = [];
	private readonly bodies: PhysicsBody[];

	constructor(private readonly context: TrackContext) {
		context.ground.showPlane(true);
		this.bodies = [createPlaneBody(context.physicsWorld)];
		for (const position of BOX_POSITIONS) this.createBox(position);
	}

	private createBox(position: { x: number; y: number; z: number }): void {
		const { scene, physicsWorld, night } = this.context;
		const mesh = new THREE.Mesh(
			new THREE.BoxGeometry(BOX_SIZE, BOX_SIZE, BOX_SIZE),
			new THREE.MeshStandardMaterial({ roughness: 0.4, color: 0xaa4444 }),
		);
		mesh.position.copy(position);
		mesh.castShadow = true;
		mesh.receiveShadow = true;
		scene.add(mesh);
		night?.cover(mesh);
		this.boxes.push(mesh);

		const half = BOX_SIZE / 2;
		const body = physicsWorld.createRigidBody({ type: "dynamic", position });
		physicsWorld.createCollider(
			{ shape: "cuboid", halfExtents: { x: half, y: half, z: half }, density: BOX_DENSITY },
			body,
		);
		physicsWorld.addEntity(body, mesh);
		this.bodies.push(body);
	}

	dispose(): void {
		for (const box of this.boxes) this.context.night?.uncover(box);
		disposeObjects(this.boxes);
		for (const body of this.bodies) this.context.physicsWorld.removeRigidBody(body);
	}
}
