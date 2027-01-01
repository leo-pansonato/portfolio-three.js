import * as THREE from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import garage from "../../data/world/garage.json";
import { disposeObjects } from "../disposeObjects";
import { uploadTextures } from "../gpuWarmup";
import CarShadows from "./CarShadows";
import FloorReflection from "./FloorReflection";
import { applyRoomLight } from "./roomMaterial";

/** Brilho das lâmpadas e da luz do dia atrás dos portões, na escala de luz da cena */
const GLOW: Readonly<Record<string, readonly [number, number, number]>> = {
	lamp: [7, 6.8, 6.3],
	outside: [5.5, 5.9, 6.4],
};

/** Desenho da garagem, compilado por `tools/assets/build_garage.mjs`. Dono da geometria, dos materiais e das texturas */
export default class GarageRoom {
	/** Folha de cada portão e a altura dela fechada (m) */
	private readonly gates: { leaf: THREE.Object3D; closedY: number }[];

	private constructor(
		readonly object: THREE.Group,
		readonly shadows: CarShadows,
		readonly reflection: FloorReflection,
	) {
		this.gates = garage.bays.map((_, bay) => {
			const leaf = object.getObjectByName(`gate_${bay}`)!;
			return { leaf, closedY: leaf.position.y };
		});
	}

	static async load(renderer: THREE.WebGLRenderer, scene: THREE.Scene, anisotropy: number): Promise<GarageRoom> {
		const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
		const { scene: room } = await loader.loadAsync("assets/garage/garage.glb");
		const shadows = new CarShadows(renderer);
		const reflection = new FloorReflection(renderer, scene);
		const textures = new Set<THREE.Texture>();
		room.traverse((object) => {
			if (!(object instanceof THREE.Mesh)) return;
			const material = object.material as THREE.MeshStandardMaterial;
			const glow = GLOW[material.name];
			if (glow) {
				object.material = new THREE.MeshBasicMaterial({ name: material.name });
				(object.material as THREE.MeshBasicMaterial).color.setRGB(...glow);
				return;
			}
			applyRoomLight(material, shadows.map, reflection.uniforms);
			for (const texture of [material.map, material.normalMap, material.roughnessMap]) {
				if (!texture) continue;
				texture.anisotropy = anisotropy;
				textures.add(texture);
			}
		});
		await Promise.all([uploadTextures(renderer, textures), shadows.compile()]);
		return new GarageRoom(room, shadows, reflection);
	}

	/** @param open 0 = fechado, 1 = recolhido acima do vão */
	setGate(bay: number, open: number): void {
		const { leaf, closedY } = this.gates[bay];
		leaf.position.y = closedY + open * garage.gate.height;
	}

	dispose(): void {
		disposeObjects([this.object]);
		this.shadows.dispose();
		this.reflection.dispose();
	}
}
