import * as THREE from "three";
import { BIOMES, BiomeId, NatureId } from "../data/biomes/biomes";
import { AsphaltSet, disposeAsphalt, loadAsphalt, TextureDetail } from "./GroundTextures";
import { uploadTextures } from "./gpuWarmup";
import PlantModel from "./PlantModel";

/** Cascalho do acostamento, em todas as paisagens */
const VERGE = "sandy_gravel_02";
/** Pontes e túneis, em todas as paisagens */
const CONCRETE = "concrete_wall_008";

interface Loaded {
	readonly soil: AsphaltSet;
	readonly models: ReadonlyMap<NatureId, PlantModel>;
}

/** Solos fotografados e plantas das paisagens: cada arquivo baixa uma vez e fica até `dispose` */
export default class BiomeAssets {
	private readonly sets = new Map<string, Promise<AsphaltSet>>();
	private readonly models = new Map<NatureId, Promise<PlantModel>>();
	private readonly biomes = new Map<BiomeId, Loaded>();
	private vergeSet: AsphaltSet | null = null;
	private concreteSet: AsphaltSet | null = null;
	private disposed = false;

	constructor(
		private readonly renderer: THREE.WebGLRenderer,
		private readonly detail: TextureDetail,
	) {}

	/** Acostamento; null até a primeira paisagem chegar */
	get verge(): AsphaltSet | null {
		return this.vergeSet;
	}

	/** Concreto; null até a primeira paisagem chegar */
	get concrete(): AsphaltSet | null {
		return this.concreteSet;
	}

	/** Uma paisagem inteira; null se ainda não chegou */
	get(id: BiomeId): Loaded | null {
		return this.biomes.get(id) ?? null;
	}

	/** Baixa e envia à placa de vídeo o que falta de uma paisagem; rejeita se faltar arquivo */
	async load(id: BiomeId): Promise<void> {
		const { scatter, undergrowth, soil } = BIOMES[id];
		const names = [...new Set([...scatter, ...undergrowth].map(({ model }) => model))];
		const [verge, concrete, set, models] = await Promise.all([
			this.loadSet(VERGE),
			this.loadSet(CONCRETE),
			this.loadSet(soil.texture),
			Promise.all(names.map((name) => this.loadModel(name))),
		]);
		if (this.disposed) return;
		this.vergeSet = verge;
		this.concreteSet = concrete;
		this.biomes.set(id, { soil: set, models: new Map(models.map((model, i) => [names[i], model])) });
	}

	private loadSet(name: string): Promise<AsphaltSet> {
		return remember(this.sets, name, async () => {
			const set = await loadAsphalt(`textures/ground/${name}`, this.renderer, this.detail);
			await uploadTextures(this.renderer, [set.color, set.surface]);
			return set;
		});
	}

	private loadModel(name: NatureId): Promise<PlantModel> {
		return remember(this.models, name, () => PlantModel.load(name, this.renderer, this.detail));
	}

	dispose(): void {
		this.disposed = true;
		this.biomes.clear();
		// também o que ainda está a caminho
		for (const set of this.sets.values()) void set.then(disposeAsphalt, () => {});
		for (const model of this.models.values())
			void model.then(
				(loaded) => loaded.dispose(),
				() => {},
			);
	}
}

/** Uma promessa por chave; a que falhar pode ser tentada de novo */
function remember<K, V>(cache: Map<K, Promise<V>>, key: K, create: () => Promise<V>): Promise<V> {
	const known = cache.get(key);
	if (known) return known;
	const created = create();
	cache.set(key, created);
	created.catch(() => cache.delete(key));
	return created;
}
