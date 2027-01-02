import * as THREE from "three";
import { TRAFFIC_COLORS, TRAFFIC_MODELS } from "../data/traffic/trafficCars";
import type Traffic from "../game/traffic/Traffic";
import ModelLoader from "../loaders/ModelLoader";
import { TRAFFIC_DETAILS, TrafficDetail, TrafficFade, TrafficMaterials, TrafficPart } from "./trafficMaterial";

type Parts = Partial<Record<TrafficPart, THREE.InstancedMesh>>;
/** Até onde um carro projeta sombra (m): além da última cascata, não há onde cair */
const SHADOW_REACH = 260;
/** Folga da escolha de nível e do corte fora da tela (m): a origem do modelo não é o centro do carro */
const MARGIN = 4;
const CAR_RADIUS = 8;

/** Lanterna acesa e freando (radiância; acima de 1 ganha o halo do bloom) */
const TAIL_LIGHT = new THREE.Color(0.5, 0.012, 0.008);
const BRAKE_LIGHT = new THREE.Color(5, 0.12, 0.06);

interface ModelMeshes {
	readonly parts: Readonly<Record<TrafficDetail, Parts>>;
	/** Do centro da carroceria até a origem do modelo */
	readonly body: THREE.Matrix4;
	/** Do centro da carroceria até o centro de cada roda, e da roda até o modelo dela */
	readonly wheels: readonly { readonly position: THREE.Vector3; readonly model: THREE.Matrix4 }[];
}

/** Desenha todo o trânsito em poucas chamadas: uma por primitiva de cada modelo e uma para todas as rodas */
export default class TrafficView {
	private readonly group = new THREE.Group();
	private models: ModelMeshes[] = [];
	private wheels: Record<TrafficDetail, THREE.InstancedMesh> | null = null;
	/** Giro das rodas de cada carro (rad) */
	private readonly spin: Float32Array;
	private readonly matrix = new THREE.Matrix4();
	private readonly pose = new THREE.Matrix4();
	private readonly turn = new THREE.Matrix4();
	private readonly scale = new THREE.Vector3(1, 1, 1);
	private readonly colors = TRAFFIC_COLORS.map((color) => new THREE.Color(color));
	private readonly frustum = new THREE.Frustum();
	private readonly bounds = new THREE.Sphere(undefined, CAR_RADIUS);
	private disposed = false;

	constructor(
		scene: THREE.Scene,
		private readonly traffic: Traffic,
		private readonly materials: TrafficMaterials,
		private readonly camera: THREE.Camera,
		private readonly fade: TrafficFade,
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
		const { camera, frustum, bounds } = this;
		frustum.setFromProjectionMatrix(
			matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
			camera.coordinateSystem,
		);
		for (const mesh of this.group.children as THREE.InstancedMesh[]) mesh.count = 0;
		this.traffic.flow.cars.forEach((car, i) => {
			if (!car.active) return;
			const { wheelRadius } = TRAFFIC_MODELS[car.model].definition.physics;
			this.spin[i] = (this.spin[i] + (car.speed / wheelRadius) * deltaTime) % (2 * Math.PI);
			const { position, quaternion } = this.traffic.poseOf(i);
			const away = position.distanceTo(camera.position);
			bounds.center.copy(position);
			const onScreen = frustum.intersectsSphere(bounds);
			// a sombra de quem está fora da tela pode cair dentro dela
			if (!onScreen && away > SHADOW_REACH) return;
			pose.compose(position, quaternion, this.scale);
			const model = models[car.model];
			matrix.multiplyMatrices(pose, model.body);
			if (away < SHADOW_REACH) this.place(model.parts.far.shadow);
			if (!onScreen) return;
			for (const detail of TRAFFIC_DETAILS) {
				if (!this.covers(detail, away)) continue;
				const { paint, trim, glass, light } = model.parts[detail];
				this.place(paint, this.colors[car.color]);
				this.place(trim);
				this.place(glass);
				this.place(light, car.braking || car.loose ? BRAKE_LIGHT : TAIL_LIGHT);
			}
			turn.makeRotationZ(-this.spin[i]);
			for (const wheel of model.wheels) {
				turn.setPosition(wheel.position);
				matrix.multiplyMatrices(pose, turn).multiply(wheel.model);
				for (const detail of TRAFFIC_DETAILS) if (this.covers(detail, away)) this.place(wheels[detail]);
			}
		});
		for (const mesh of this.group.children as THREE.InstancedMesh[]) {
			mesh.visible = mesh.count > 0;
			if (!mesh.visible) continue;
			for (const attribute of [mesh.instanceMatrix, mesh.instanceColor]) {
				if (!attribute) continue;
				attribute.clearUpdateRanges();
				attribute.addUpdateRange(0, mesh.count * attribute.itemSize);
				attribute.needsUpdate = true;
			}
		}
	}

	/** O nível aparece a esta distância da câmera (m); nas trocas, dois ao mesmo tempo */
	private covers(detail: TrafficDetail, away: number): boolean {
		const [from, , , to] = this.fade[detail];
		return away > from - MARGIN && away < to + MARGIN;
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
		const wheels = { near: rolling.near.trim!, far: rolling.far.trim!, mini: rolling.mini.trim! };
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
			...this.models.flatMap((model) => TRAFFIC_DETAILS.flatMap((detail) => Object.values(model.parts[detail]))),
			...Object.values(wheels),
		);
		this.update(0);
		parent?.add(this.group);
	}

	/** Malhas repetidas de um arquivo; a geometria é copiada sem quantização, com a escala do nó */
	private createParts(source: THREE.Object3D, count: number): Record<TrafficDetail, Parts> {
		const parts: Record<TrafficDetail, Parts> = { near: {}, far: {}, mini: {} };
		source.updateMatrixWorld(true);
		source.traverse((object) => {
			if (!(object instanceof THREE.Mesh)) return;
			const [detail, part] = (object.material as THREE.Material).name.split("_") as [TrafficDetail, TrafficPart];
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
			const mesh = new THREE.InstancedMesh(geometry, this.materials[detail][part], count);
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
