import * as THREE from "three";
import garage from "../../data/world/garage.json";
import { PhysicsBody } from "../../physics/PhysicsWorld";
import type { ShadowCaster } from "../../render/garage/CarShadows";
import GarageRoom from "../../render/garage/GarageRoom";
import { GROUND } from "../../render/Ground";
import FlatSurface from "../../world/FlatSurface";
import { createPlaneBody, Scenery, Track, TrackContext } from "./Track";

/** Tempo para um portão recolher (s) */
const GATE_TIME = 1.3;
/** Metade da espessura das paredes (m) */
const WALL = 0.25;
/** Os móveis encostados na parede do fundo contam como parede até aqui (m) */
const FURNITURE = 0.75;

/** Garagem do jogador: a sala, as paredes que seguram o carro e os portões */
export default class GarageTrack implements Track {
	readonly surface = new FlatSurface(GROUND.size / 2);
	readonly ready: Promise<void>;
	private room: GarageRoom | null = null;
	private readonly bodies: PhysicsBody[];
	private readonly gateBodies: (PhysicsBody | null)[];
	/** Quanto cada portão já abriu (0–1) */
	private readonly opening: (number | null)[] = garage.bays.map(() => null);
	private disposed = false;
	/** Lado da imagem refletida no piso sobre o da tela */
	private reflections = 0;
	/** Os shaders da sala estão sendo compilados */
	private preparing = false;

	constructor(private readonly context: TrackContext) {
		context.ground.hidePlane();
		context.night?.showPlane(true);
		const [back, front] = garage.room.x;
		const [left, right] = garage.room.z;
		const { width, height } = garage.gate;
		const roomHeight = garage.room.height;
		this.bodies = [
			createPlaneBody(context.physicsWorld),
			this.createWall([back - 1, 0, left], [back + FURNITURE, roomHeight, right]),
			this.createWall([back, 0, left - 2 * WALL], [front, roomHeight, left]),
			this.createWall([back, 0, right], [front, roomHeight, right + 2 * WALL]),
		];
		// pilares entre os portões
		let edge = left;
		for (const bay of [...garage.bays].sort((a, b) => a - b)) {
			this.bodies.push(this.createWall([front, 0, edge], [front + 2 * WALL, height, bay - width / 2]));
			edge = bay + width / 2;
		}
		this.bodies.push(this.createWall([front, 0, edge], [front + 2 * WALL, height, right]));
		this.gateBodies = garage.bays.map((bay) =>
			this.createWall([front + 0.1, 0, bay - width / 2], [front + 0.2, height, bay + width / 2]),
		);
		this.ready = context.scenery ? this.loadRoom(context.scenery) : Promise.resolve();
	}

	private createWall(low: readonly number[], high: readonly number[]): PhysicsBody {
		const { physicsWorld } = this.context;
		const middle = (axis: number) => (low[axis] + high[axis]) / 2;
		const half = (axis: number) => (high[axis] - low[axis]) / 2;
		const body = physicsWorld.createRigidBody({
			type: "static",
			position: { x: middle(0), y: middle(1), z: middle(2) },
		});
		physicsWorld.createCollider({ shape: "cuboid", halfExtents: { x: half(0), y: half(1), z: half(2) } }, body);
		return body;
	}

	private async loadRoom({ renderer, textures, reflections, prepare }: Scenery): Promise<void> {
		this.reflections = reflections;
		try {
			const room = await GarageRoom.load(renderer, this.context.scene, textures.anisotropy);
			if (this.disposed) {
				room.dispose();
				return;
			}
			this.room = room;
			room.reflection.setScale(this.reflections);
			room.object.visible = false;
			this.context.scene.add(room.object);
			this.preparing = true;
			try {
				await prepare(room.object);
			} finally {
				this.preparing = false;
				if (this.disposed) room.dispose();
			}
			room.object.visible = true;
		} catch (error) {
			// sem a sala ainda dá para escolher o carro e sair
			console.error("Erro ao carregar a garagem", error);
			if (!this.disposed) this.context.ground.showPlane(false);
		}
	}

	/** A sala está na cena; sem renderer (testes), não há o que esperar */
	get isBuilt(): boolean {
		return this.room !== null || !this.context.scenery;
	}

	/** Abre o portão de uma vaga; quem bate nele fechado para */
	openGate(bay: number): void {
		if (this.opening[bay] !== null) return;
		this.opening[bay] = 0;
		const body = this.gateBodies[bay];
		if (body) this.context.physicsWorld.removeRigidBody(body);
		this.gateBodies[bay] = null;
	}

	/** Sombra e reflexo dos carros na pose deste quadro, um por vaga; null = nenhum */
	castShadows(cars: readonly (ShadowCaster | null)[]): void {
		if (!this.room) return;
		const { shadows, reflection } = this.room;
		for (let bay = 0; bay < cars.length; bay++) {
			shadows.set(bay, cars[bay]);
			reflection.set(bay, cars[bay]?.objects ?? null);
		}
	}

	setScenery({ reflections }: Scenery): void {
		this.reflections = reflections;
		this.room?.reflection.setScale(reflections);
	}

	/** Prepara o reflexo dos carros no piso para a imagem que `camera` vai fazer */
	drawReflection(camera: THREE.PerspectiveCamera): void {
		if (this.room?.object.visible) this.room.reflection.render(camera);
	}

	update(deltaTime: number): void {
		for (let bay = 0; bay < this.opening.length; bay++) {
			const open = this.opening[bay];
			if (open === null || open >= 1) continue;
			const next = Math.min(1, open + deltaTime / GATE_TIME);
			this.opening[bay] = next;
			this.room?.setGate(bay, THREE.MathUtils.smoothstep(next, 0, 1));
		}
	}

	dispose(): void {
		this.disposed = true;
		// descartar um material durante a compilação prenderia a fila da placa de vídeo
		if (this.preparing) this.room?.object.removeFromParent();
		else this.room?.dispose();
		for (const body of [...this.bodies, ...this.gateBodies])
			if (body) this.context.physicsWorld.removeRigidBody(body);
	}
}
