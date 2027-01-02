import * as THREE from "three";
import { COUNTRY_ROAD, RoadShape } from "../../data/world/roads";
import { PhysicsBody } from "../../physics/PhysicsWorld";
import GroundDetail from "../../render/GroundDetail";
import MountainRange from "../../render/MountainRange";
import { tunnelUniforms } from "../../render/tunnelLight";
import { ROW_STEP } from "../../world/road/RoadPath";
import { buildRoadMesh } from "../../world/road/roadMesh";
import { createRoadPose, locateOnRoad, placeOnRoad } from "../../world/road/roadPlace";
import type { Plant } from "../../world/biomes/scatter";
import RoadWorld, { RoadChunk, WorldChunk, WorldSink } from "../../world/RoadWorld";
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
/** Atrito da lataria nas muretas e nos guarda-corpos: raspa e segue, sem agarrar */
const BARRIER_FRICTION = 0.25;
/** Até onde o trânsito dentro de um túnel é visto (linhas da via) */
const TUNNEL_VIEW_ROWS = 400;

/** O que um pedaço do mundo tem na cena e na física */
interface Placed {
	readonly meshes: readonly (THREE.Mesh | THREE.LineSegments)[];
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
	private readonly car = { x: 0, y: 0, z: 0 };
	private readonly solidsFrom = { x: NaN, z: NaN };
	private readonly place = { along: 0, offset: 0 };
	private readonly pose = createRoadPose();
	private readonly mountains: MountainRange;
	private readonly detail: GroundDetail;

	constructor(
		private readonly context: TrackContext,
		shape: RoadShape = COUNTRY_ROAD,
	) {
		context.ground.hidePlane(shape.lanes);
		context.night?.showPlane(false);
		context.night?.setRoadLanes(shape.lanes);
		this.group.name = "estrada";
		this.detail = new GroundDetail(context.ground.seenFrom);
		this.built = new Promise((resolve) => (this.setReady = resolve));
		this.surface = new RoadWorld(context.roadSeed, this, shape, context.landscape);
		const { offset, height, length, width } = this.surface.structures.tunnel.lamp;
		tunnelUniforms.tunnelLamps.value.set(offset, height, length, width);
		this.mountains = context.ground.createMountains(this.surface);
		this.group.add(this.mountains.mesh);
		this.mountains.follow(0, 0);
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
		this.lightTunnel();
	}

	/** Diz aos materiais dos carros onde ficam as bocas do túnel mais próximo e em que ponto da via o jogador está */
	private lightTunnel(): void {
		const { surface, car, place, pose } = this;
		const { path, structures, origin } = surface;
		const { tunnelMouths, tunnelRoad, tunnelPlace } = tunnelUniforms;
		locateOnRoad(path, car.x, car.z, place);
		const tunnel = structures.tunnelAround(place.along / ROW_STEP, TUNNEL_VIEW_ROWS);
		const [entry, exit] = tunnelMouths.value;
		// por cima do morro ou ao lado dele é dia
		const { portal, crown } = structures.tunnel;
		const above = car.y > path.height(Math.round(place.along / ROW_STEP)) + crown;
		if (!tunnel || above || Math.abs(place.offset) > portal) {
			entry.setScalar(0);
			exit.setScalar(0);
			return;
		}
		const mouth = (out: THREE.Vector4, row: number, inward: 1 | -1) => {
			const { axis } = path;
			const at = 4 * row;
			out.set(axis[at] - origin.x, axis[at + 1] - origin.z, inward * axis[at + 3], -inward * axis[at + 2]);
		};
		mouth(entry, tunnel.from, 1);
		mouth(exit, tunnel.to, -1);
		placeOnRoad(path, place.along, 0, pose);
		const { position, forward } = pose;
		const flat = 1 / Math.sqrt(forward.x * forward.x + forward.z * forward.z);
		tunnelRoad.value.set(position.x - origin.x, position.z - origin.z, forward.x * flat, forward.z * flat);
		tunnelPlace.value.set(place.along, position.y);
	}

	follow(x: number, z: number, y = 0): OriginShift | null {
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
		this.car.y = y;
		this.car.x = x - shift.x + surface.origin.x;
		this.car.z = z - shift.z + surface.origin.z;
		this.mountains.follow(this.car.x, this.car.z);
		this.detail.follow(this.car.x, this.car.z);
		if (this.setReady && surface.pending === 0 && this.mountains.mesh.visible) {
			this.setReady();
			this.setReady = null;
		}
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
		const meshes = chunk.kind === "road" ? this.createRoad(chunk) : this.createTerrain(chunk);
		for (const mesh of meshes) {
			mesh.updateMatrix();
			mesh.matrixAutoUpdate = false;
			this.group.add(mesh);
			if (!(mesh instanceof THREE.Mesh)) continue;
			this.context.night?.coverRoad(mesh, mesh.name === "road" ? "road" : "terrain");
		}
		const bodies = chunk.kind === "road" ? this.createStructureBodies(chunk) : this.createGroundBodies(chunk);
		this.placed.set(chunk, { meshes, bodies });
		if (chunk.kind !== "road") this.landscape?.add(chunk);
	}

	/** Chamado pelo `RoadWorld` quando um pedaço ficou para trás */
	remove(chunk: WorldChunk): void {
		const { meshes, bodies } = this.placed.get(chunk)!;
		this.placed.delete(chunk);
		if (chunk.kind !== "road") this.landscape?.remove(chunk);
		for (const body of bodies) this.context.physicsWorld.removeRigidBody(body);
		for (const mesh of meshes) {
			if (mesh instanceof THREE.Mesh) {
				this.context.night?.uncover(mesh);
				this.detail.remove(mesh);
			}
			mesh.removeFromParent();
			mesh.geometry.dispose();
		}
	}

	private createGroundBodies(chunk: Exclude<WorldChunk, RoadChunk>): PhysicsBody[] {
		const { physicsWorld } = this.context;
		const { origin } = this.surface;
		return buildTerrainColliders(chunk).map(({ x, z, size, quads, heights, opened }) => {
			const position = { x: x - origin.x, y: 0, z: z - origin.z };
			const body = physicsWorld.createRigidBody({ type: "static", position });
			if (opened) physicsWorld.createTrimeshCollider(body, opened.positions, opened.indices);
			else physicsWorld.createHeightfieldCollider(body, heights, quads, size);
			return body;
		});
	}

	/** A via só tem corpo onde há estrutura: no resto, o terreno passa logo abaixo dela */
	private createStructureBodies({ strip, structures }: RoadChunk): PhysicsBody[] {
		if (structures.boxes.length === 0) return [];
		const { physicsWorld } = this.context;
		const { origin } = this.surface;
		const [x, z] = strip.axis;
		const body = physicsWorld.createRigidBody({
			type: "static",
			position: { x: x - origin.x, y: 0, z: z - origin.z },
		});
		for (const { position, rotation, halfExtents } of structures.boxes)
			physicsWorld.createCollider(
				{ shape: "cuboid", halfExtents, rotation, translation: position, friction: BARRIER_FRICTION },
				body,
			);
		return [body];
	}

	private createRoad({ strip, structures }: RoadChunk): (THREE.Mesh | THREE.LineSegments)[] {
		const [x, z] = strip.axis;
		const { ground } = this.context;
		const data = buildRoadMesh(strip, ROAD_SUBDIVISIONS, { x, z });
		const road = ground.createRoad(data);
		const meshes: (THREE.Mesh | THREE.LineSegments)[] = [road];
		if (structures.mesh) meshes.push(ground.createStructure(structures.mesh));
		if (structures.wires.length > 0) meshes.push(ground.createWires(structures.wires));
		for (const mesh of meshes) mesh.position.set(x, 0, z);
		this.detail.add(road, data.coarser);
		return meshes;
	}

	private createTerrain(chunk: Exclude<WorldChunk, RoadChunk>): THREE.Mesh[] {
		const data = buildTerrainMesh(chunk);
		if (!data) return [];
		const mesh = this.context.ground.createTerrain(data);
		mesh.position.set(chunk.grid.x, 0, chunk.grid.z);
		this.detail.add(mesh, data.coarser);
		return [mesh];
	}

	dispose(): void {
		this.group.removeFromParent();
		this.landscape?.dispose();
		this.landscape = null;
		this.mountains.dispose();
		this.surface.clear();
		for (const body of this.solids.values()) this.context.physicsWorld.removeRigidBody(body);
		this.solids.clear();
		this.context.night?.showPlane(true);
		for (const mouth of tunnelUniforms.tunnelMouths.value) mouth.setScalar(0);
	}
}
