import * as THREE from "three";
import { COUNTRY_ROAD, RoadShape } from "../../data/world/roads";
import { PhysicsBody } from "../../physics/PhysicsWorld";
import { buildRoadMesh } from "../../world/road/roadMesh";
import type { Plant } from "../../world/biomes/scatter";
import RoadWorld, { WorldChunk, WorldSink } from "../../world/RoadWorld";
import { buildTerrainColliders, buildTerrainMesh } from "../../world/terrain/terrainMesh";
import RoadLandscape from "./RoadLandscape";
import { OriginShift, Scenery, Track, TrackContext } from "./Track";

/** Vãos desenhados entre duas linhas da via (a cada 2 m) */
const ROAD_SUBDIVISIONS = 2;
/** Tempo por quadro para gerar o que falta (ms): dirigindo e enquanto a vista ainda não encheu pela primeira vez */
const BUILD_BUDGET = 2;
const FILL_BUDGET = 8;
/**
 * Quando o carro passa de `far` m do zero, o zero anda `step` m até ele: longe da origem, a física e a placa de vídeo
 * perdem precisão. O passo é múltiplo da repetição das texturas do piso, que não se movem.
 */
const ORIGIN = { far: 768, step: 512 };
/** Troncos e pedras só têm corpo perto do carro (m): entram a menos de `near` e saem a mais de `far` */
const SOLID = { near: 64, far: 96, step: 16 };

/** O que um pedaço do mundo tem na cena e na física */
interface Placed {
	readonly mesh: THREE.Mesh | null;
	readonly bodies: readonly PhysicsBody[];
}

/** Estrada sem fim: desenho e colisores do que o `RoadWorld` gera em volta do carro */
export default class RoadTrack implements Track, WorldSink {
	readonly surface: RoadWorld;
	private readonly built: Promise<void>;
	private setReady: (() => void) | null = null;
	/** Fica na cena do começo ao fim: tirar um pedaço direto dela desfaria a sombra do material, que é de todos */
	private readonly group = new THREE.Group();
	private readonly placed = new Map<WorldChunk, Placed>();
	private readonly shift = { x: 0, z: 0 };
	private landscape: RoadLandscape | null = null;
	private readonly solids = new Map<Plant, PhysicsBody>();
	/** Onde o carro está no mundo (m), e onde estava na última revisão dos corpos */
	private readonly car = { x: 0, z: 0 };
	private readonly solidsFrom = { x: NaN, z: NaN };

	constructor(
		private readonly context: TrackContext,
		shape: RoadShape = COUNTRY_ROAD,
	) {
		context.ground.hidePlane(shape.lanes);
		context.night?.showPlane(false);
		context.night?.setRoadLanes(shape.lanes);
		this.group.name = "estrada";
		this.built = new Promise((resolve) => (this.setReady = resolve));
		this.surface = new RoadWorld(context.roadSeed, this, shape, context.landscape);
		if (context.scenery) this.setScenery(context.scenery);
		this.surface.follow(0, 0);
		context.scene.add(this.group);
	}

	get world(): RoadWorld {
		return this.surface;
	}

	/** A vista montada e a paisagem da largada desenhada */
	get ready(): Promise<void> {
		return Promise.all([this.built, this.landscape?.ready]).then(() => {});
	}

	setScenery(scenery: Scenery): void {
		this.landscape?.dispose();
		const landscape = new RoadLandscape(this.context.scene, this.surface, this.context.ground, scenery);
		for (const chunk of this.placed.keys()) if (chunk.kind !== "road") landscape.add(chunk);
		this.landscape = landscape;
	}

	update(deltaTime: number): void {
		this.landscape?.update(this.car.x, this.car.z, deltaTime);
	}

	follow(x: number, z: number): OriginShift | null {
		const { surface, shift } = this;
		shift.x = Math.abs(x) > ORIGIN.far ? Math.round(x / ORIGIN.step) * ORIGIN.step : 0;
		shift.z = Math.abs(z) > ORIGIN.far ? Math.round(z / ORIGIN.step) * ORIGIN.step : 0;
		const shifted = shift.x !== 0 || shift.z !== 0;
		if (shifted) {
			surface.origin.x += shift.x;
			surface.origin.z += shift.z;
			this.group.position.set(-surface.origin.x, 0, -surface.origin.z);
			// antes de montar qualquer pedaço: os corpos novos já nascem no lugar certo
			this.context.physicsWorld.shiftOrigin(shift.x, shift.z);
		}
		surface.follow(x - shift.x, z - shift.z);

		const end = performance.now() + (this.setReady ? FILL_BUDGET : BUILD_BUDGET);
		while (surface.build() && performance.now() < end);
		if (this.setReady && surface.pending === 0) {
			this.setReady();
			this.setReady = null;
		}
		this.car.x = x - shift.x + surface.origin.x;
		this.car.z = z - shift.z + surface.origin.z;
		this.placeSolids();
		return shifted ? shift : null;
	}

	/** Dá corpo aos troncos e às pedras que chegaram perto do carro e tira o dos que ficaram longe */
	private placeSolids(): void {
		const { car, solids, solidsFrom } = this;
		const { physicsWorld } = this.context;
		if (Math.max(Math.abs(car.x - solidsFrom.x), Math.abs(car.z - solidsFrom.z)) < SOLID.step) return;
		solidsFrom.x = car.x;
		solidsFrom.z = car.z;
		const away = ({ x, z }: Plant) => Math.max(Math.abs(x - car.x), Math.abs(z - car.z));
		for (const [plant, body] of solids) {
			if (away(plant) <= SOLID.far) continue;
			physicsWorld.removeRigidBody(body);
			solids.delete(plant);
		}
		const { origin } = this.surface;
		for (const chunk of this.placed.keys()) {
			if (chunk.kind === "road") continue;
			const { x, z, quads, step } = chunk.grid;
			const size = quads * step;
			const reach = SOLID.near;
			if (car.x < x - reach || car.x > x + size + reach || car.z < z - reach || car.z > z + size + reach)
				continue;
			for (const plant of chunk.plants) {
				const { solid } = plant;
				if (!solid || solids.has(plant) || away(plant) > SOLID.near) continue;
				const { radius } = solid;
				const halfHeight = solid.height / 2;
				const body = physicsWorld.createRigidBody({
					type: "static",
					position: { x: plant.x - origin.x, y: plant.y + halfHeight, z: plant.z - origin.z },
				});
				physicsWorld.createCollider({ shape: "cylinder", radius, halfHeight }, body);
				solids.set(plant, body);
			}
		}
	}

	/** Chamado pelo `RoadWorld` quando um pedaço fica pronto */
	add(chunk: WorldChunk): void {
		const mesh = chunk.kind === "road" ? this.createRoad(chunk.strip) : this.createTerrain(chunk);
		if (mesh) {
			mesh.updateMatrix();
			mesh.matrixAutoUpdate = false;
			this.group.add(mesh);
			this.context.night?.coverRoad(mesh, chunk.kind === "road" ? "road" : "terrain");
		}
		// a via não tem colisor próprio: o terreno passa logo abaixo dela
		const colliders = chunk.kind === "road" ? [] : buildTerrainColliders(chunk);
		const { physicsWorld } = this.context;
		const { origin } = this.surface;
		const bodies = colliders.map(({ x, z, size, quads, heights }) => {
			const position = { x: x - origin.x, y: 0, z: z - origin.z };
			const body = physicsWorld.createRigidBody({ type: "static", position });
			physicsWorld.createHeightfieldCollider(body, heights, quads, size);
			return body;
		});
		this.placed.set(chunk, { mesh, bodies });
		if (chunk.kind !== "road") this.landscape?.add(chunk);
	}

	/** Chamado pelo `RoadWorld` quando um pedaço ficou para trás */
	remove(chunk: WorldChunk): void {
		const { mesh, bodies } = this.placed.get(chunk)!;
		this.placed.delete(chunk);
		if (chunk.kind !== "road") this.landscape?.remove(chunk);
		for (const body of bodies) this.context.physicsWorld.removeRigidBody(body);
		if (!mesh) return;
		this.context.night?.uncover(mesh);
		mesh.removeFromParent();
		mesh.geometry.dispose();
	}

	private createRoad(strip: Parameters<typeof buildRoadMesh>[0]): THREE.Mesh {
		const [x, z] = strip.axis;
		const mesh = this.context.ground.createRoad(buildRoadMesh(strip, ROAD_SUBDIVISIONS, 0, { x, z }));
		mesh.position.set(x, 0, z);
		return mesh;
	}

	private createTerrain(chunk: Exclude<WorldChunk, { kind: "road" }>): THREE.Mesh | null {
		const data = buildTerrainMesh(chunk);
		if (!data) return null;
		const mesh = this.context.ground.createTerrain(data);
		mesh.position.set(chunk.grid.x, 0, chunk.grid.z);
		return mesh;
	}

	dispose(): void {
		this.group.removeFromParent();
		this.landscape?.dispose();
		this.landscape = null;
		this.surface.clear();
		for (const body of this.solids.values()) this.context.physicsWorld.removeRigidBody(body);
		this.solids.clear();
		this.context.night?.showPlane(true);
	}
}
