import * as THREE from "three";
import { TRAFFIC_LEVELS, TrafficLevel } from "../data/traffic/trafficCars";
import Traffic from "../game/traffic/Traffic";
import { PhysicsBody, PhysicsWorld } from "../physics/PhysicsWorld";
import { createTrafficMaterials, TRAFFIC_FADE, TrafficFade, TrafficMaterials } from "../render/trafficMaterial";
import TrafficView from "../render/TrafficView";
import type RoadWorld from "../world/RoadWorld";
import GameComponent from "./GameComponent";

/** O trânsito da pista em uso, se ela tiver: simulação e desenho montados e desmontados juntos */
export default class TrafficLayer extends GameComponent {
	traffic: Traffic | null = null;
	/** Impulso trocado entre o jogador e o trânsito neste quadro (N·s) */
	hitImpulse = 0;
	private view: TrafficView | null = null;
	private readonly materials: TrafficMaterials;
	/** Uma malha de cada variante de shader, para compilar antes de o trânsito aparecer */
	readonly samples = new THREE.Group();

	constructor(
		private readonly scene: THREE.Scene,
		private readonly physicsWorld: PhysicsWorld,
		private readonly camera: THREE.Camera,
		private readonly driverBody: () => PhysicsBody,
		private readonly fade: TrafficFade = TRAFFIC_FADE,
	) {
		super();
		this.materials = createTrafficMaterials(fade);
		const geometry = new THREE.PlaneGeometry();
		const white = new Float32Array(3 * geometry.attributes.position.count).fill(1);
		geometry.setAttribute("color", new THREE.BufferAttribute(white, 3));
		for (const [part, material] of Object.values(this.materials).flatMap(Object.entries<THREE.Material>)) {
			const sample = new THREE.InstancedMesh(geometry, material, 1);
			if (part === "paint" || part === "light") sample.setColorAt(0, new THREE.Color());
			sample.receiveShadow = part !== "light" && part !== "shadow";
			this.samples.add(sample);
		}
	}

	/** Refaz o trânsito; sem via, ou no nível "off", só desfaz */
	rebuild(world: RoadWorld | null, level: TrafficLevel, seed: number): void {
		this.view?.dispose();
		this.traffic?.dispose();
		this.view = this.traffic = null;
		const { cars } = TRAFFIC_LEVELS[level];
		if (!world || cars === 0) return;
		this.traffic = new Traffic(this.physicsWorld, world, cars, seed, this.driverBody);
		this.view = new TrafficView(this.scene, this.traffic, this.materials, this.camera, this.fade);
	}

	update(deltaTime: number): void {
		this.hitImpulse = this.traffic?.collectHits() ?? 0;
		this.view?.update(deltaTime);
	}
}
