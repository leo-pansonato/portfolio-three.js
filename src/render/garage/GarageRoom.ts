import * as THREE from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import garage from "../../data/world/garage.json";
import type { Vec3 } from "../../data/vehicles/types";
import { disposeObjects } from "../disposeObjects";
import { uploadTextures } from "../gpuWarmup";
import type { Pose } from "../VehicleView";
import { applyRoomLight, createShadedCars } from "./roomMaterial";

/** Brilho das lâmpadas e da luz do dia atrás dos portões, na escala de luz da cena */
const GLOW: Readonly<Record<string, readonly [number, number, number]>> = {
	lamp: [7, 6.8, 6.3],
	outside: [5.5, 5.9, 6.4],
};
/** Vão entre o piso e a carroceria (m) */
const CLEARANCE = 0.16;

/** Desenho da garagem, compilado por `tools/assets/build_garage.mjs`. Dono da geometria, dos materiais e das texturas */
export default class GarageRoom {
	/** Folha de cada portão e a altura dela fechada (m) */
	private readonly gates: { leaf: THREE.Object3D; closedY: number }[];
	private readonly position = new THREE.Vector3();
	private readonly scale = new THREE.Vector3(1, 1, 1);

	private constructor(
		readonly object: THREE.Group,
		private readonly cars: ReturnType<typeof createShadedCars>,
	) {
		this.gates = garage.bays.map((_, bay) => {
			const leaf = object.getObjectByName(`gate_${bay}`)!;
			return { leaf, closedY: leaf.position.y };
		});
	}

	static async load(renderer: THREE.WebGLRenderer, anisotropy: number): Promise<GarageRoom> {
		const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
		const { scene } = await loader.loadAsync("assets/garage/garage.glb");
		const cars = createShadedCars();
		const textures = new Set<THREE.Texture>();
		scene.traverse((object) => {
			if (!(object instanceof THREE.Mesh)) return;
			const material = object.material as THREE.MeshStandardMaterial;
			const glow = GLOW[material.name];
			if (glow) {
				object.material = new THREE.MeshBasicMaterial({ name: material.name });
				(object.material as THREE.MeshBasicMaterial).color.setRGB(...glow);
				return;
			}
			applyRoomLight(material, cars);
			for (const texture of [material.map, material.normalMap, material.roughnessMap]) {
				if (!texture) continue;
				texture.anisotropy = anisotropy;
				textures.add(texture);
			}
		});
		await uploadTextures(renderer, textures);
		return new GarageRoom(scene, cars);
	}

	/** @param open 0 = fechado, 1 = recolhido acima do vão */
	setGate(bay: number, open: number): void {
		const { leaf, closedY } = this.gates[bay];
		leaf.position.y = closedY + open * garage.gate.height;
	}

	/**
	 * Um carro tira a luz do que está em volta dele
	 * @param index um por vaga
	 * @param pose do chassi; null = sem carro
	 * @param size comprimento, altura e largura (m)
	 */
	shadeCar(index: number, pose: Pose | null, size: Readonly<Vec3> | null): void {
		const half = this.cars.carHalves.value[index];
		if (!pose || !size) {
			half.setScalar(0);
			return;
		}
		// do vão livre à linha da cintura: acima dela o carro é estreito
		half.set(0.47 * size.x, 0.3 * size.y, 0.46 * size.z);
		this.position.copy(pose.position).setY(CLEARANCE + half.y);
		this.cars.carBoxes.value[index].compose(this.position, pose.quaternion, this.scale).invert();
	}

	dispose(): void {
		disposeObjects([this.object]);
	}
}
