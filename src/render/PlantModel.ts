import * as THREE from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { NatureId } from "../data/biomes/biomes";
import type { TextureDetail } from "./GroundTextures";
import { uploadTextures } from "./gpuWarmup";
import { disposeImageTexture, shrinkImage } from "./imageTexture";

/** Vistas do quadro de longe dentro da imagem dele */
interface FarFrames {
	readonly first: number;
	readonly views: number;
	readonly columns: number;
	readonly rows: number;
}

export interface PlantPart {
	readonly geometry: THREE.BufferGeometry;
	readonly material: THREE.MeshStandardMaterial;
	/** Folhagem recortada em quadros, em vez de sólido */
	readonly leaves: boolean;
	/** Só no quadro de longe */
	readonly frames: FarFrames | null;
}

type Level = "near" | "low" | "far";
/** Partes de uma variante: `near` de perto, `low` de média distância e `far` de longe; as duas últimas podem faltar */
export type PlantVariant = Readonly<Record<Level, PlantPart[]>>;

/** Nó do arquivo: variante e parte */
const NODE = /^(\d+)_(near|cards|low|far)/;

/** Planta ou pedra compilada por `tools/assets/build_nature.mjs`. Dona das geometrias, dos materiais e das texturas */
export default class PlantModel {
	private static loader: GLTFLoader | null = null;

	private constructor(
		readonly variants: readonly PlantVariant[],
		private readonly textures: readonly THREE.Texture[],
	) {}

	static async load(name: NatureId, renderer: THREE.WebGLRenderer, detail: TextureDetail): Promise<PlantModel> {
		const loader = (PlantModel.loader ??= new GLTFLoader().setMeshoptDecoder(MeshoptDecoder));
		const { scene } = await loader.loadAsync(`assets/nature/${name}.glb`);
		scene.updateMatrixWorld(true);
		const variants: PlantVariant[] = [];
		const textures = new Set<THREE.Texture>();
		scene.traverse((object) => {
			if (!(object instanceof THREE.Mesh)) return;
			// um nó com várias partes vira um grupo: o nome e as medidas ficam nele
			const node = object.parent && NODE.test(object.parent.name) ? object.parent : object;
			const [, index, kind] = NODE.exec(node.name)!;
			const material = object.material as THREE.MeshStandardMaterial;
			for (const texture of [material.map, material.normalMap]) if (texture) textures.add(texture);
			const level = kind === "cards" ? "near" : (kind as Level);
			(variants[Number(index)] ??= { near: [], low: [], far: [] })[level].push({
				geometry: bake(object.geometry as THREE.BufferGeometry, object.matrixWorld),
				material,
				leaves: material.alphaTest > 0,
				frames: level === "far" ? (node.userData as FarFrames) : null,
			});
		});
		for (const texture of textures) {
			texture.anisotropy = Math.min(4, detail.anisotropy);
			texture.image = await shrinkImage(texture.image as ImageBitmap, detail.maxSize);
			texture.needsUpdate = true;
		}
		await uploadTextures(renderer, textures);
		return new PlantModel(variants, [...textures]);
	}

	dispose(): void {
		for (const texture of this.textures) disposeImageTexture(texture);
		for (const { near, low, far } of this.variants)
			for (const { geometry, material } of [...near, ...low, ...far]) {
				geometry.dispose();
				material.dispose();
			}
	}
}

/** Posições e normais em ponto flutuante, já no lugar: no arquivo vêm em inteiros, com a escala no nó */
function bake(source: THREE.BufferGeometry, matrix: THREE.Matrix4): THREE.BufferGeometry {
	const geometry = new THREE.BufferGeometry();
	for (const name of ["position", "normal", "uv"]) {
		const { count, itemSize } = source.getAttribute(name);
		const attribute = source.getAttribute(name);
		const values = new Float32Array(count * itemSize);
		for (let i = 0; i < count; i++)
			for (let c = 0; c < itemSize; c++) values[i * itemSize + c] = attribute.getComponent(i, c);
		geometry.setAttribute(name, new THREE.BufferAttribute(values, itemSize));
	}
	geometry.setIndex(source.getIndex());
	return geometry.applyMatrix4(matrix);
}
