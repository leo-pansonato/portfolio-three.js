import * as THREE from "three";
import { TRAFFIC_MODELS } from "../data/traffic/trafficCars";
import type { VehicleDefinition } from "../data/vehicles/types";
import SceneMotion, { BoxShape, WheelShape } from "../render/motion/SceneMotion";
import GameComponent from "./GameComponent";
import type Player from "./Player";
import type TrafficLayer from "./TrafficLayer";

/** Retrovisores, fora do sólido de colisão, e folga nos outros lados (m) */
const MIRRORS = 0.14;
const SLACK = 0.06;
/** O fundo da caixa fica entre o para-choque e o piso, que não anda com o carro (m) */
const CLEARANCE = -0.02;
/** Trânsito mais longe que isto da câmera fica com o movimento da paisagem; rodas, só nos mais próximos (m) */
const BOX_REACH = 110;
const WHEEL_REACH = 35;
/** Chave do carro do jogador em `SceneMotion`; as do trânsito são os índices deles */
const PLAYER_KEY = -1;
/** O aro fica recuado em relação à lateral do pneu (m) */
const RIM_INSET = 0.05;

interface CarShape {
	readonly box: BoxShape;
	readonly wheel: WheelShape;
}

function shapeOf({ physics }: VehicleDefinition): CarShape {
	const bounds = new THREE.Box3();
	const point = new THREE.Vector3();
	for (const hull of physics.hulls)
		for (let i = 0; i < hull.length; i += 3) bounds.expandByPoint(point.fromArray(hull, i));
	bounds.min.add(point.set(-SLACK, CLEARANCE, -MIRRORS));
	bounds.max.add(point.set(SLACK, SLACK, MIRRORS));
	return {
		box: {
			center: bounds.getCenter(new THREE.Vector3()),
			half: bounds.getSize(new THREE.Vector3()).multiplyScalar(0.5),
		},
		wheel: { radius: physics.wheelRadius, width: physics.treadWidth - RIM_INSET },
	};
}

/** Conta ao desfoque de movimento como a câmera, o carro do jogador e o trânsito se mexeram; atualizar depois deles */
export default class MotionLayer extends GameComponent {
	private readonly shapes = new WeakMap<VehicleDefinition, CarShape>();
	private readonly wheelPosition = new THREE.Vector3();
	private on = false;

	constructor(
		private readonly motion: SceneMotion,
		private readonly camera: THREE.PerspectiveCamera,
		private readonly player: Player,
		private readonly trafficLayer: TrafficLayer,
	) {
		super();
	}

	/** Desligado, não custa nada */
	set enabled(enabled: boolean) {
		if (enabled === this.on) return;
		this.on = enabled;
		this.motion.reset();
	}

	override update(deltaTime: number): void {
		if (!this.on) return;
		const { motion, camera, player } = this;
		camera.updateMatrixWorld();
		motion.begin(deltaTime, camera);
		const { box, wheel } = this.shapeFor(player.getDefinition());
		motion.addBox(PLAYER_KEY, player.chassisPose, box);
		const { wheels } = player.getTelemetry();
		player.wheelPoses.forEach(({ worldPosition, worldQuaternion }, i) =>
			motion.addWheel(worldPosition, worldQuaternion, wheel, wheels[i].angularVelocity),
		);
		this.addTraffic();
	}

	private addTraffic(): void {
		const { traffic } = this.trafficLayer;
		if (!traffic) return;
		const { motion, camera, wheelPosition } = this;
		traffic.flow.cars.forEach((car, i) => {
			if (!car.active) return;
			const pose = traffic.poseOf(i);
			const away = pose.position.distanceTo(camera.position);
			if (away > BOX_REACH) return;
			const { definition, height } = TRAFFIC_MODELS[car.model];
			const { box, wheel } = this.shapeFor(definition);
			motion.addBox(i, pose, box);
			if (away > WHEEL_REACH) return;
			const { wheelRadius } = definition.physics;
			for (const { position } of definition.wheels.adjustments) {
				wheelPosition.set(position.x, wheelRadius - height, position.z).applyQuaternion(pose.quaternion);
				motion.addWheel(wheelPosition.add(pose.position), pose.quaternion, wheel, car.speed / wheelRadius);
			}
		});
	}

	private shapeFor(definition: VehicleDefinition): CarShape {
		let shape = this.shapes.get(definition);
		if (!shape) this.shapes.set(definition, (shape = shapeOf(definition)));
		return shape;
	}
}
