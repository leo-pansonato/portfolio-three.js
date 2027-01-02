import * as THREE from "three";
import { BiomeId, BIOMES, NatureId } from "../../data/biomes/biomes";
import type Ground from "../../render/Ground";
import type { Soil } from "../../render/Ground";
import Vegetation from "../../render/Vegetation";
import WindLeaves from "../../render/WindLeaves";
import { createBiomeBlend, TRANSITION } from "../../world/biomes/BiomeMap";
import type RoadWorld from "../../world/RoadWorld";
import type { TerrainChunk } from "../../world/RoadWorld";
import { createSurfaceSample } from "../../world/SurfaceProbe";
import type { Scenery } from "./Track";

/** Solo e plantas em volta do carro numa estrada sem fim: pede cada paisagem antes de ela entrar na vista */
export default class RoadLandscape {
	/** Resolve com a paisagem da largada pronta; não rejeita */
	readonly ready: Promise<void>;
	private readonly vegetation: Vegetation;
	private readonly leaves = new WindLeaves((x, z) => this.leafFloor(x, z));
	private readonly floor = createSurfaceSample();
	private readonly blend = createBiomeBlend();
	private from: BiomeId;
	private to: BiomeId;
	private disposed = false;

	constructor(
		scene: THREE.Scene,
		private readonly world: RoadWorld,
		private readonly ground: Ground,
		private readonly scenery: Scenery,
	) {
		this.vegetation = new Vegetation(
			scene,
			(minX, minZ, size, amount) => world.undergrowth(minX, minZ, size, amount),
			scenery.vegetation,
			scenery.prepare,
		);
		scene.add(this.leaves.mesh);
		void scenery.prepare(this.leaves.mesh);
		({ from: this.from, to: this.to } = world.biomes.nearest(world.origin.x));
		this.ready = this.load(this.from);
		void this.ready.then(() => this.load(this.to));
	}

	add(chunk: TerrainChunk): void {
		this.vegetation.add(chunk, chunk.plants);
	}

	remove(chunk: TerrainChunk): void {
		this.vegetation.remove(chunk);
	}

	/** @param x posição do carro no mundo (m) */
	update(x: number, z: number, deltaTime: number): void {
		const { world, ground } = this;
		const { from, to, middle } = world.biomes.nearest(x);
		if (from !== this.from || to !== this.to) {
			this.from = from;
			this.to = to;
			this.applySoils();
			void this.load(from).then(() => this.load(to));
		}
		if (middle === Infinity) ground.setSoilRamp(0, 0);
		else ground.setSoilRamp(1 / TRANSITION, (world.origin.x - middle) / TRANSITION + 0.5);
		this.vegetation.setOrigin(world.origin.x, world.origin.z);
		this.vegetation.update(x, z, deltaTime);
		this.leaves.mesh.position.set(-world.origin.x, 0, -world.origin.z);
		this.leaves.update(x, z, deltaTime, this.scenery.vegetation.amount * this.fallenLeaves(x));
	}

	/** Quanto há de folha caída em `x` (0–1), misturado na transição entre duas paisagens */
	private fallenLeaves(x: number): number {
		const { from, to, t } = this.world.biomes.at(x, this.blend);
		return BIOMES[from].fallenLeaves + t * (BIOMES[to].fallenLeaves - BIOMES[from].fallenLeaves);
	}

	/** O vento limpa as pontes, e nos túneis não caem folhas */
	private leafFloor(x: number, z: number): number | null {
		const { world, floor } = this;
		if (world.structures.at(Math.round(world.path.rowAt(x)))) return null;
		return world.sample(x - world.origin.x, z - world.origin.z, Infinity, floor) ? floor.height : null;
	}

	private async load(id: BiomeId): Promise<void> {
		const { assets } = this.scenery;
		if (this.disposed) return;
		try {
			await assets.load(id);
		} catch (error) {
			console.error(`Erro ao carregar a paisagem ${BIOMES[id].name}`, error);
			return;
		}
		const loaded = assets.get(id);
		if (this.disposed || !loaded) return;
		this.applySoils();
		const low = new Set<NatureId>(BIOMES[id].undergrowth.map(({ model }) => model));
		await this.vegetation.addModels(loaded.models, low);
	}

	private applySoils(): void {
		const { assets } = this.scenery;
		const soilOf = (id: BiomeId): Soil => ({ ...BIOMES[id].soil, set: assets.get(id)?.soil ?? null });
		this.ground.setSoils([soilOf(this.from), soilOf(this.to)], assets.verge, assets.concrete);
	}

	/** Os arquivos baixados ficam: são do `BiomeAssets` */
	dispose(): void {
		this.disposed = true;
		this.ground.setSoils(null, null, null);
		this.vegetation.dispose();
		this.leaves.dispose();
	}
}
