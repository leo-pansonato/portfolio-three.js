import * as THREE from "three";
import { PhysicsBody, PhysicsWorld } from "../../physics/PhysicsWorld";
import Ground, { GROUND } from "../../render/Ground";
import NightStage from "../../render/NightStage";
import { SurfaceProbe } from "../../world/SurfaceProbe";

/** O que uma pista usa para se montar; nada disto é dela */
export interface TrackContext {
	readonly scene: THREE.Scene;
	readonly physicsWorld: PhysicsWorld;
	readonly ground: Ground;
	readonly night: NightStage | null;
}

/**
 * Lugar para dirigir: piso que as rodas consultam, desenho e colisores. Em todos a largada é a mesma, na origem e
 * virada para +X.
 */
export interface Track {
	readonly surface: SurfaceProbe;
	/** Tira da cena e do mundo físico tudo o que a pista criou */
	dispose(): void;
}

/** Corpo que segura o chassi e os objetos no plano do piso */
export function createPlaneBody(physicsWorld: PhysicsWorld): PhysicsBody {
	const body = physicsWorld.createRigidBody({ type: "static", position: { x: 0, y: 0, z: 0 } });
	physicsWorld.createGroundCollider(body, 0.8, GROUND.size / 2);
	return body;
}
