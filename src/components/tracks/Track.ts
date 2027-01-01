import * as THREE from "three";
import { PhysicsBody, PhysicsWorld } from "../../physics/PhysicsWorld";
import type { LandscapeId } from "../../data/biomes/biomes";
import type BiomeAssets from "../../render/BiomeAssets";
import Ground, { GROUND } from "../../render/Ground";
import type { TextureDetail } from "../../render/GroundTextures";
import NightStage from "../../render/NightStage";
import type { VegetationDetail } from "../../render/Vegetation";
import type RoadWorld from "../../world/RoadWorld";
import { SurfaceProbe } from "../../world/SurfaceProbe";

/** O que é preciso para desenhar as paisagens */
export interface Scenery {
	readonly renderer: THREE.WebGLRenderer;
	readonly textures: TextureDetail;
	readonly assets: BiomeAssets;
	readonly vegetation: VegetationDetail;
	/** Lado da imagem refletida no piso da garagem sobre o da tela; 0 = sem reflexo */
	readonly reflections: number;
	/** Configura os materiais de um objeto que já está na cena e compila os shaders dele */
	readonly prepare: (object: THREE.Object3D) => Promise<void>;
}

/** O que uma pista usa para se montar; nada disto é dela */
export interface TrackContext {
	readonly scene: THREE.Scene;
	readonly physicsWorld: PhysicsWorld;
	readonly ground: Ground;
	readonly night: NightStage | null;
	/** Qual das estradas sem fim gerar */
	readonly roadSeed: number;
	/** Paisagem das estradas sem fim */
	readonly landscape: LandscapeId;
	/** null = sem plantas nem solos fotografados (testes) */
	readonly scenery: Scenery | null;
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
	 * Nas que crescem com o carro: chamado a cada quadro, antes da física, com a posição e a altura dele (m).
	 * Se devolver um deslocamento, a cena da pista e todos os corpos físicos já recuaram; falta recuar o mesmo tanto o
	 * que mais tiver posição no mundo.
	 */
	follow?(x: number, z: number, y: number): OriginShift | null;
	/** Chamado a cada quadro, depois de `follow` */
	update?(deltaTime: number): void;
	/** Passa a desenhar a paisagem com outra qualidade */
	setScenery?(scenery: Scenery): void;
	/** Tira da cena e do mundo físico tudo o que a pista criou */
	dispose(): void;
}

/** Corpo que segura o chassi e os objetos no plano do piso */
export function createPlaneBody(physicsWorld: PhysicsWorld): PhysicsBody {
	const body = physicsWorld.createRigidBody({ type: "static", position: { x: 0, y: 0, z: 0 } });
	physicsWorld.createGroundCollider(body, 0.8, GROUND.size / 2);
	return body;
}
