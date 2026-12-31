import * as THREE from "three";
import { TRAFFIC_COLORS, TRAFFIC_MODELS } from "../data/traffic/trafficCars";
import type Traffic from "../game/traffic/Traffic";
import ModelLoader from "../loaders/ModelLoader";

/** Primitivas de `tools/assets/build_traffic.mjs` */
type Part = "paint" | "trim" | "glass" | "light" | "shadow";
/** Níveis de detalhe: a até `NEAR` m da câmera, e o resto; a sombra é uma só */
const DETAILS = ["near", "far"] as const;
type Detail = (typeof DETAILS)[number];
type Parts = Partial<Record<Part, THREE.InstancedMesh>>;
const NEAR = 45;

/** Lanterna acesa e freando (radiância; acima de 1 ganha o halo do bloom) */
const TAIL_LIGHT = new THREE.Color(0.5, 0.012, 0.008);
const BRAKE_LIGHT = new THREE.Color(5, 0.12, 0.06);

export function createTrafficMaterials(): Record<Part, THREE.Material> {
	return {
		paint: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.35, roughness: 0.32 }),
		trim: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.3, roughness: 0.5 }),
		glass: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.9, roughness: 0.06 }),
		light: new THREE.MeshBasicMaterial(),
		// como a dos veículos: só existe nos mapas de sombra
		shadow: new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }),
	};
}

interface ModelMeshes {
	readonly parts: Readonly<Record<Detail, Parts>>;
	/** Do centro da carroceria até a origem do modelo */
	readonly body: THREE.Matrix4;
	/** Do centro da carroceria até o centro de cada roda, e da roda até o modelo dela */
	readonly wheels: readonly { readonly position: THREE.Vector3; readonly model: THREE.Matrix4 }[];
}

/** Desenha todo o trânsito em poucas chamadas: uma por primitiva de cada modelo e uma para todas as rodas */
export default class TrafficView {
	private readonly group = new THREE.Group();
	private models: ModelMeshes[] = [];
	private wheels: Record<Detail, THREE.InstancedMesh> | null = null;
	/** Giro das rodas de cada carro (rad) */
	private readonly spin: Float32Array;
	private readonly matrix = new THREE.Matrix4();
	private readonly pose = new THREE.Matrix4();
	private readonly turn = new THREE.Matrix4();
	private readonly scale = new THREE.Vector3(1, 1, 1);
	private readonly colors = TRAFFIC_COLORS.map((color) => new THREE.Color(color));
	private disposed = false;

	constructor(
		scene: THREE.Scene,
		private readonly traffic: Traffic,
		private readonly materials: Record<Part, THREE.Material>,
		private readonly camera: THREE.Camera,
		loader: ModelLoader = new ModelLoader(),
	) {
		this.group.name = "transito";
		this.spin = new Float32Array(traffic.flow.cars.length);
		scene.add(this.group);
		void this.load(loader).catch((error: unknown) => console.error("Erro ao carregar o trânsito:", error));
	}

	update(deltaTime: number): void {
		const { wheels, models, matrix, pose, turn } = this;
		if (!wheels) return;
		for (const mesh of this.group.children as THREE.InstancedMesh[]) mesh.count = 0;
		this.traffic.flow.cars.forEach((car, i) => {
			if (!car.active) return;
			const { position, quaternion } = this.traffic.poseOf(i);
			pose.compose(position, quaternion, this.scale);
			const model = models[car.model];
			matrix.multiplyMatrices(pose, model.body);
			const detail = position.distanceToSquared(this.camera.position) < NEAR * NEAR ? "near" : "far";
			const { paint, trim, glass, light } = model.parts[detail];
			this.place(paint, this.colors[car.color]);
			this.place(trim);
			this.place(glass);
			this.place(light, car.braking || car.loose ? BRAKE_LIGHT : TAIL_LIGHT);
			this.place(model.parts.far.shadow);
			const { wheelRadius } = TRAFFIC_MODELS[car.model].definition.physics;
			this.spin[i] = (this.spin[i] + (car.speed / wheelRadius) * deltaTime) % (2 * Math.PI);
			turn.makeRotationZ(-this.spin[i]);
			for (const wheel of model.wheels) {
				turn.setPosition(wheel.position);
				matrix.multiplyMatrices(pose, turn).multiply(wheel.model);
				this.place(wheels[detail]);
			}
		});
		for (const mesh of this.group.children as THREE.InstancedMesh[]) {
			mesh.instanceMatrix.needsUpdate = true;
			if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
		}
	}

	/** Mais uma cópia desta malha, na matriz atual */
	private place(mesh: THREE.InstancedMesh | undefined, color?: THREE.Color): void {
		if (!mesh) return;
		mesh.setMatrixAt(mesh.count, this.matrix);
		if (color) mesh.setColorAt(mesh.count, color);
		mesh.count++;
	}

	dispose(): void {
		this.disposed = true;
		this.group.removeFromParent();
		for (const mesh of this.group.children as THREE.InstancedMesh[]) {
			mesh.geometry.dispose();
			mesh.dispose();
		}
		this.wheels = null;
	}

	private async load(loader: ModelLoader): Promise<void> {
		const count = this.spin.length;
		const paths = TRAFFIC_MODELS.map(({ definition }) => definition.body.modelPath);
		paths.push(TRAFFIC_MODELS[0].definition.wheels.modelPath);
		const sources = await Promise.all(
			paths.map((path) => loader.loadModel(path.replace(/\.glb$/, ".traffic.glb"))),
		);
		const parts = sources.map((source, i) =>
			this.createParts(source!, i < TRAFFIC_MODELS.length ? count : 4 * count),
		);
		for (const source of sources) loader.releaseModel(source!);
		if (this.disposed) return;
		const rolling = parts.pop()!;
		const wheels = { near: rolling.near.trim!, far: rolling.far.trim! };
		this.models = TRAFFIC_MODELS.map(({ definition, height }, i) => {
			const { body, wheels: rims, physics } = definition;
			const euler = ({ x, y, z }: { x: number; y: number; z: number }) =>
				new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));
			return {
				parts: parts[i],
				body: new THREE.Matrix4().compose(
					new THREE.Vector3(body.position.x, body.position.y, body.position.z),
					euler(body.rotation),
					new THREE.Vector3(body.scale.x, body.scale.y, body.scale.z),
				),
				wheels: rims.adjustments.map(({ position, rotation }) => ({
					position: new THREE.Vector3(position.x, physics.wheelRadius - height, position.z),
					model: new THREE.Matrix4().compose(
						new THREE.Vector3(),
						// à direita, meia-volta: o aro fica para fora
						euler(rotation).premultiply(euler({ x: 0, y: position.z > 0 ? Math.PI : 0, z: 0 })),
						new THREE.Vector3(rims.scale.x, rims.scale.y, rims.scale.z),
					),
				})),
			};
		});
		this.wheels = wheels;
		// só depois de cheio: entrar na cena é o que põe os materiais nas cascatas de sombra
		const { parent } = this.group;
		this.group.removeFromParent();
		this.group.add(
			...this.models.flatMap((model) => DETAILS.flatMap((detail) => Object.values(model.parts[detail]))),
			wheels.near,
			wheels.far,
		);
		this.update(0);
		parent?.add(this.group);
	}

	/** Malhas repetidas de um arquivo; a geometria é copiada sem quantização, com a escala do nó */
	private createParts(source: THREE.Object3D, count: number): Record<Detail, Parts> {
		const parts: Record<Detail, Parts> = { near: {}, far: {} };
		source.updateMatrixWorld(true);
		source.traverse((object) => {
			if (!(object instanceof THREE.Mesh)) return;
			const [detail, part] = (object.material as THREE.Material).name.split("_") as [Detail, Part];
			const original = object.geometry as THREE.BufferGeometry;
			const geometry = new THREE.BufferGeometry();
			geometry.setIndex(original.index!.clone());
			for (const [name, attribute] of Object.entries(original.attributes)) {
				const values = new Float32Array(3 * attribute.count);
				for (let i = 0; i < attribute.count; i++)
					for (let c = 0; c < 3; c++) values[3 * i + c] = attribute.getComponent(i, c);
				geometry.setAttribute(name, new THREE.BufferAttribute(values, 3));
			}
			geometry.applyMatrix4(object.matrixWorld);
			const mesh = new THREE.InstancedMesh(geometry, this.materials[part], count);
			mesh.name = part;
			mesh.castShadow = part === "shadow";
			mesh.receiveShadow = part !== "shadow" && part !== "light";
			// as cópias ficam espalhadas: a esfera de uma só não diz se há alguma na tela
			mesh.frustumCulled = false;
			if (part === "paint" || part === "light") mesh.setColorAt(0, this.colors[0]);
			parts[detail][part] = mesh;
		});
		return parts;
	}
}
