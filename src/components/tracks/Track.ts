import * as THREE from "three";
import { PhysicsBody, PhysicsWorld } from "../../physics/PhysicsWorld";
import Ground, { GROUND } from "../../render/Ground";
import NightStage from "../../render/NightStage";
import type RoadWorld from "../../world/RoadWorld";
import { SurfaceProbe } from "../../world/SurfaceProbe";

/** O que uma pista usa para se montar; nada disto é dela */
export interface TrackContext {
	readonly scene: THREE.Scene;
	readonly physicsWorld: PhysicsWorld;
	readonly ground: Ground;
	readonly night: NightStage | null;
	/** Qual das estradas sem fim gerar */
	readonly roadSeed: number;
}

/** Quanto o zero do mundo andou (m) */
export type OriginShift = Readonly<{ x: number; z: number }>;

/**
 * Lugar para dirigir: piso que as rodas consultam, desenho e colisores. Em todos a largada é a mesma, na origem e
 * virada para +X.
 */
export interface Track {
	readonly surface: SurfaceProbe;
	/** Nas estradas sem fim, a via */
	readonly world?: RoadWorld;
	/** Nas pistas que se montam aos poucos: resolve quando a vista está completa, desde que `follow` seja chamado */
	readonly ready?: Promise<void>;
	/**
	 * Nas que crescem com o carro: chamado a cada quadro, antes da física, com a posição dele (m).
	 * Se devolver um deslocamento, tudo o que não é da pista e tem posição no mundo precisa recuar o mesmo tanto.
	 */
	follow?(x: number, z: number): OriginShift | null;
	/** Tira da cena e do mundo físico tudo o que a pista criou */
	dispose(): void;
}

/** Corpo que segura o chassi e os objetos no plano do piso */
export function createPlaneBody(physicsWorld: PhysicsWorld): PhysicsBody {
	const body = physicsWorld.createRigidBody({ type: "static", position: { x: 0, y: 0, z: 0 } });
	physicsWorld.createGroundCollider(body, 0.8, GROUND.size / 2);
	return body;
}
