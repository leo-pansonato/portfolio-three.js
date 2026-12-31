import * as THREE from "three";
import { testTrack } from "../../data/world/testTrack";
import { PhysicsBody } from "../../physics/PhysicsWorld";
import { GROUND } from "../../render/Ground";
import FlatSurface from "../../world/FlatSurface";
import { buildRoadCollider, buildRoadMesh } from "../../world/road/roadMesh";
import { buildRoadStrip } from "../../world/road/RoadStrip";
import RoadSurface from "../../world/road/RoadSurface";
import { createPlaneBody, Track, TrackContext } from "./Track";

/** Vãos desenhados entre duas linhas da grade da via: a malha fica a poucos milímetros da curva que as rodas seguem */
const ROAD_SUBDIVISIONS = 2;

/** Volta de testes com relevo sobre a planície: desenho, piso das rodas e malha que segura o chassi, da mesma grade */
export default class TestTrack implements Track {
	readonly surface: RoadSurface;
	private readonly road: THREE.Mesh;
	private readonly bodies: PhysicsBody[];

	constructor(private readonly context: TrackContext) {
		const { scene, physicsWorld, ground, night } = context;
		ground.showPlane(false);
		const strip = buildRoadStrip(testTrack);
		this.surface = new RoadSurface(strip, new FlatSurface(GROUND.size / 2));
		this.road = ground.createRoad(buildRoadMesh(strip, ROAD_SUBDIVISIONS));
		scene.add(this.road);
		night?.setRoadLanes(2);
		night?.coverRoad(this.road);

		const collider = buildRoadCollider(strip);
		const body = physicsWorld.createRigidBody({ type: "static", position: { x: 0, y: 0, z: 0 } });
		physicsWorld.createTrimeshCollider(body, collider.positions, collider.indices);
		this.bodies = [createPlaneBody(physicsWorld), body];
	}

	dispose(): void {
		this.context.night?.uncover(this.road);
		this.road.removeFromParent();
		this.road.geometry.dispose();
		for (const body of this.bodies) this.context.physicsWorld.removeRigidBody(body);
	}
}
