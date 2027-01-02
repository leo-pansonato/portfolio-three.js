import * as THREE from "three";
import type { NatureId } from "../data/biomes/biomes";
import type { Plant } from "../world/biomes/scatter";
import { DrawOrder } from "./layers";
import type PlantModel from "./PlantModel";
import type { PlantPart, PlantVariant } from "./PlantModel";
import { createClump } from "./plantClump";
import { createFarShadowMaterial, createPlantMaterial, PlantLook } from "./plantMaterial";

/** O que a qualidade gráfica muda nas plantas */
export interface VegetationDetail {
	/** Até onde as árvores têm folhas em quadros (m); além, uma foto */
	readonly near: number;
	/** Até onde há árvores (m) */
	readonly far: number;
	/** Até onde há plantas baixas (m) e quantas delas (0–1) */
	readonly undergrowth: number;
	readonly amount: number;
	/** Tufos de capim por moita */
	readonly tufts: number;
}

/** Números guardados por planta: x, y, z (m, no mundo), cosseno e seno do giro vezes a escala, a escala e a espécie */
const STRIDE = 7;
/** Quanto se anda até refazer as listas (m), e a folga delas: a câmera fica atrás do carro */
const STEP = 12;
const MARGIN = STEP + 10;
/** Fração da distância em que um nível se funde ao seguinte; as plantas baixas somem mais devagar */
const BLEND = 0.18;
const LOW_BLEND = 0.4;
/** Até onde o capim é desenhado em moitas (fração do alcance das plantas baixas), e a largura do tufo de longe */
const CLUMP_REACH = 0.36;
const WIDE = 1.7;
/** Onde o nível do meio começa e onde as pedras somem (múltiplos da distância `near`) */
const MIDDLE = 0.4;
const ROCK_REACH = 4;
/** Lado dos quadrados de plantas baixas (m) e tempo por quadro para semear (ms) */
const PATCH = 16;
const SOW_BUDGET = 1;
/** Maior número de quadrados por linha do mundo: junta os dois índices numa chave só */
const PATCH_ROW = 2 ** 26;
/** Espera mínima entre refazer a lista por causa de plantas baixas novas (s) */
const SOW_INTERVAL = 0.12;
const TREE: PlantLook = { sway: 0.012, shade: 0.01, grounded: 0, tint: [0.9, 1, 0.75] };
const LOW: PlantLook = { sway: 0.16, shade: 0.3, grounded: 0.6, tint: [1, 1, 1] };
/** O que cada espécie tem de diferente */
const LOOKS: Partial<Record<NatureId, Partial<PlantLook>>> = {
	fir: { tint: [0.72, 1.08, 0.58] },
	tree: { tint: [0.8, 1.1, 0.55] },
	grass: { shade: 0.12, grounded: 0.9, tint: [0.9, 1.45, 0.5] },
	shrub: { shade: 0.8, tint: [0.75, 1.05, 0.55] },
	fern: { tint: [0.8, 1.1, 0.6] },
	rooibos: { tint: [0.85, 0.9, 0.6] },
};

/** Uma parte de uma variante num nível: uma chamada de desenho */
class Batch {
	readonly mesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
	private count = 0;

	constructor(part: PlantPart, fade: THREE.Vector4, look: PlantLook, shadow: boolean) {
		this.mesh = new THREE.InstancedMesh(part.geometry, createPlantMaterial(part, fade, look), 64);
		this.mesh.frustumCulled = false;
		this.mesh.matrixAutoUpdate = false;
		this.mesh.receiveShadow = true;
		this.mesh.castShadow = shadow;
		this.mesh.visible = false;
		if (part.frames) this.mesh.renderOrder = DrawOrder.FAR_PLANTS;
		if (shadow && part.frames) this.mesh.customDepthMaterial = createFarShadowMaterial(part);
	}

	begin(): void {
		this.count = 0;
	}

	/** Acrescenta a planta que começa em `at`, com a posição a partir de (centerX, centerZ) */
	push(plants: Float32Array, at: number, centerX: number, centerZ: number): void {
		if ((this.count + 1) * 16 > this.mesh.instanceMatrix.array.length) this.grow();
		const m = this.mesh.instanceMatrix.array;
		const to = this.count++ * 16;
		const cos = plants[at + 3];
		const sin = plants[at + 4];
		m[to] = cos;
		m[to + 2] = -sin;
		m[to + 5] = plants[at + 5];
		m[to + 8] = sin;
		m[to + 10] = cos;
		m[to + 12] = plants[at] - centerX;
		m[to + 13] = plants[at + 1];
		m[to + 14] = plants[at + 2] - centerZ;
		m[to + 15] = 1;
	}

	end(centerX: number, centerZ: number): void {
		const { mesh, count } = this;
		mesh.count = count;
		mesh.visible = count > 0;
		mesh.matrix.makeTranslation(centerX, 0, centerZ);
		mesh.matrixWorldNeedsUpdate = true;
		mesh.instanceMatrix.clearUpdateRanges();
		mesh.instanceMatrix.addUpdateRange(0, count * 16);
		mesh.instanceMatrix.needsUpdate = true;
	}

	/** O dobro do espaço; `dispose` libera na placa a memória antiga, e a malha continua valendo */
	private grow(): void {
		const { mesh } = this;
		const larger = new Float32Array(mesh.instanceMatrix.array.length * 2);
		larger.set(mesh.instanceMatrix.array);
		mesh.dispose();
		mesh.instanceMatrix = new THREE.InstancedBufferAttribute(larger, 16);
	}

	dispose(): void {
		this.mesh.removeFromParent();
		this.mesh.material.dispose();
		this.mesh.customDepthMaterial?.dispose();
		this.mesh.dispose();
	}
}

/** Um nível de uma variante e as distâncias em que ele vale (m) */
interface Level {
	readonly batches: readonly Batch[];
	readonly from: number;
	readonly to: number;
}

/** Plantas baixas de um quadrado do mundo; null enquanto o terreno de lá não existe */
export type Sow = (minX: number, minZ: number, size: number, amount: number) => readonly Plant[] | null;

/**
 * Plantas e pedras em volta do carro: poucas chamadas de desenho, uma por parte de cada variante, com as listas refeitas
 * a cada poucos metros. Perto, folhas em quadros; longe, uma foto que se vira para a câmera; um nível se funde ao outro
 * em pontos. Dona das malhas e dos materiais delas; os modelos são de quem os carregou.
 */
export default class Vegetation {
	private readonly group = new THREE.Group();
	/** Onde começam, em `variants`, as variantes de cada espécie já baixada */
	private readonly species = new Map<NatureId, { first: number; count: number }>();
	private readonly variants: Level[][] = [];
	/** Os níveis das plantas baixas e os das árvores e pedras: cada grupo é refeito quando muda */
	private readonly low: Level[] = [];
	private readonly tall: Level[] = [];
	private readonly chunks = new Map<object, { plants: readonly Plant[]; data: Float32Array | null }>();
	private readonly patches = new Map<number, { data: Float32Array; x: number; z: number }>();
	private readonly center = { x: NaN, z: NaN };
	/** Geometrias próprias; as outras são dos modelos */
	private readonly ownGeometries: THREE.BufferGeometry[] = [];
	private stale = true;
	private staleUndergrowth = false;
	private sinceSown = 0;

	/** @param prepare configura os materiais como a cena fará e compila os shaders, antes de eles aparecerem */
	constructor(
		scene: THREE.Scene,
		private readonly sowPatch: Sow,
		private readonly detail: VegetationDetail,
		private readonly prepare: (object: THREE.Object3D) => Promise<void>,
	) {
		this.group.name = "vegetação";
		scene.add(this.group);
	}

	/** Passa a desenhar estas espécies; `low` são as plantas baixas. Resolve com os shaders compilados */
	async addModels(models: ReadonlyMap<NatureId, PlantModel>, low: ReadonlySet<NatureId>): Promise<void> {
		const added = new THREE.Group();
		for (const [name, model] of models) {
			if (this.species.has(name)) continue;
			this.species.set(name, { first: this.variants.length, count: model.variants.length });
			for (const variant of model.variants) {
				const look = { ...(low.has(name) ? LOW : TREE), ...LOOKS[name] };
				const levels = low.has(name)
					? this.createLow(variant, look, name === "grass")
					: this.createLevels(variant, look);
				for (const { batches } of levels) for (const { mesh } of batches) added.add(mesh);
				this.variants.push(levels);
				(low.has(name) ? this.low : this.tall).push(...levels);
			}
		}
		if (added.children.length === 0) return;
		this.group.add(added);
		await this.prepare(added);
		// o que já estava no mundo agora tem com que ser desenhado
		for (const entry of this.chunks.values()) entry.data = null;
		this.patches.clear();
		this.stale = true;
	}

	private createLow({ near }: PlantVariant, look: PlantLook, clumped: boolean): Level[] {
		const { undergrowth, tufts } = this.detail;
		if (!clumped || tufts === 1) return [createLevel(near, 0, undergrowth, LOW_BLEND, look, false)];
		// um tufo só, largo, cobre o mesmo chão visto de longe: o que pesa no capim é a quantidade de vértices
		const reach = CLUMP_REACH * undergrowth;
		const cards = Array.from({ length: tufts }, (_, i) => (i === 0 ? 3 : 2));
		const wide = near.map((part) => this.own(part, createClump(part.geometry, [2], WIDE)));
		const clumps = near.map((part) => this.own(part, createClump(part.geometry, cards)));
		return [
			createLevel(clumps, 0, reach, LOW_BLEND, look, false),
			createLevel(wide, reach, undergrowth, LOW_BLEND, look, false, LOW_BLEND),
		];
	}

	private own(part: PlantPart, geometry: THREE.BufferGeometry): PlantPart {
		this.ownGeometries.push(geometry);
		return { ...part, geometry };
	}

	private createLevels({ near: full, low, far: picture }: PlantVariant, look: PlantLook): Level[] {
		const { near, far } = this.detail;
		// a sombra de uma árvore é sempre a da foto: dezenas de quadros recortados em cada mapa custavam mais que a imagem
		const pictured = picture.length > 0;
		const solid = pictured ? near : Math.min(far, ROCK_REACH * near);
		const middle = low.length > 0 ? MIDDLE * near : solid;
		const levels = [createLevel(full, 0, middle, BLEND, look, !pictured)];
		if (low.length > 0) levels.push(createLevel(low, middle, solid, BLEND, look, !pictured));
		if (pictured) levels.push({ ...createLevel(picture, near, far, BLEND, look, true), from: 0 });
		return levels;
	}

	/** Árvores e pedras de um pedaço do mundo; `key` as identifica em `remove` */
	add(key: object, plants: readonly Plant[]): void {
		if (plants.length === 0) return;
		this.chunks.set(key, { plants, data: null });
		this.stale = true;
	}

	remove(key: object): void {
		if (this.chunks.delete(key)) this.stale = true;
	}

	/** Lugar do zero da cena no mundo (m) */
	setOrigin(x: number, z: number): void {
		const { position } = this.group;
		if (position.x === -x && position.z === -z) return;
		position.set(-x, 0, -z);
	}

	/** @param x posição do carro no mundo (m) */
	update(x: number, z: number, deltaTime: number): void {
		if (this.variants.length === 0) return;
		const { center } = this;
		const moved = !(Math.max(Math.abs(x - center.x), Math.abs(z - center.z)) < STEP);
		this.sinceSown += deltaTime;
		this.sow(x, z);
		if (!moved && !this.stale && !(this.staleUndergrowth && this.sinceSown > SOW_INTERVAL)) return;
		if (moved) {
			center.x = x;
			center.z = z;
		}
		if (moved || this.stale) {
			begin(this.tall);
			for (const chunk of this.chunks.values()) this.fill((chunk.data ??= this.pack(chunk.plants)));
			this.end(this.tall);
		}
		if (moved || this.staleUndergrowth) {
			begin(this.low);
			for (const { data } of this.patches.values()) this.fill(data);
			this.end(this.low);
		}
		this.sinceSown = 0;
		this.stale = this.staleUndergrowth = false;
	}

	private end(levels: readonly Level[]): void {
		for (const { batches } of levels) for (const batch of batches) batch.end(this.center.x, this.center.z);
	}

	private fill(data: Float32Array): void {
		const { variants, center } = this;
		for (let at = 0; at < data.length; at += STRIDE) {
			const dx = data[at] - center.x;
			const dz = data[at + 2] - center.z;
			const away = Math.sqrt(dx * dx + dz * dz);
			for (const { batches, from, to } of variants[data[at + 6]]) {
				if (away < from - MARGIN || away > to + MARGIN) continue;
				for (const batch of batches) batch.push(data, at, center.x, center.z);
			}
		}
	}

	/** Só as espécies que já chegaram */
	private pack(plants: readonly Plant[]): Float32Array {
		const data = new Float32Array(plants.length * STRIDE);
		let at = 0;
		for (const { model, variant, x, y, z, scale, turn } of plants) {
			const species = this.species.get(model);
			if (!species) continue;
			data[at] = x;
			data[at + 1] = y;
			data[at + 2] = z;
			data[at + 3] = Math.cos(turn) * scale;
			data[at + 4] = Math.sin(turn) * scale;
			data[at + 5] = scale;
			data[at + 6] = species.first + Math.floor(variant * species.count);
			at += STRIDE;
		}
		return data.subarray(0, at);
	}

	/** Semeia os quadrados que faltam em volta do carro, os mais perto antes, e esquece os que ficaram para trás */
	private sow(x: number, z: number): void {
		const { undergrowth, amount } = this.detail;
		const reach = undergrowth + MARGIN;
		for (const [key, patch] of this.patches) {
			if (distanceToPatch(patch.x, patch.z, x, z) <= reach + PATCH) continue;
			this.patches.delete(key);
			this.staleUndergrowth = true;
		}
		const end = performance.now() + SOW_BUDGET;
		const rings = Math.ceil(reach / PATCH);
		const i = Math.floor(x / PATCH);
		const j = Math.floor(z / PATCH);
		for (let ring = 0; ring <= rings; ring++) {
			for (let di = -ring; di <= ring; di++) {
				// nas bordas de cima e de baixo do anel, todos; nas laterais, só os dois extremos
				const stride = Math.abs(di) === ring ? 1 : 2 * ring;
				for (let dj = -ring; dj <= ring; dj += stride) {
					const key = (i + di) * PATCH_ROW + j + dj;
					const minX = (i + di) * PATCH;
					const minZ = (j + dj) * PATCH;
					if (this.patches.has(key) || distanceToPatch(minX, minZ, x, z) > reach) continue;
					const plants = this.sowPatch(minX, minZ, PATCH, amount);
					if (!plants) continue;
					this.patches.set(key, { data: this.pack(plants), x: minX, z: minZ });
					this.staleUndergrowth = true;
					if (performance.now() > end) return;
				}
			}
		}
	}

	dispose(): void {
		// primeiro o grupo inteiro: sair da cena é o que tira os materiais das cascatas de sombra
		this.group.removeFromParent();
		for (const levels of this.variants)
			for (const { batches } of levels) for (const batch of batches) batch.dispose();
		for (const geometry of this.ownGeometries) geometry.dispose();
		this.chunks.clear();
		this.patches.clear();
	}
}

/** Do ponto (x, z) ao quadrado de plantas baixas que começa em (minX, minZ) (m) */
function distanceToPatch(minX: number, minZ: number, x: number, z: number): number {
	const dx = Math.max(minX - x, 0, x - minX - PATCH);
	const dz = Math.max(minZ - z, 0, z - minZ - PATCH);
	return Math.sqrt(dx * dx + dz * dz);
}

function begin(levels: readonly Level[]): void {
	for (const { batches } of levels) for (const batch of batches) batch.begin();
}

/** Um nível começa a surgir onde o anterior começa a sumir */
function createLevel(
	parts: readonly PlantPart[],
	from: number,
	to: number,
	blend: number,
	look: PlantLook,
	shadow: boolean,
	/** O do nível anterior */
	blendIn = BLEND,
): Level {
	const start = from * (1 - blendIn);
	const fade = new THREE.Vector4(from > 0 ? start : -2, from > 0 ? from : -1, to * (1 - blend), to);
	return { batches: parts.map((part) => new Batch(part, fade, look, shadow)), from: start, to };
}
