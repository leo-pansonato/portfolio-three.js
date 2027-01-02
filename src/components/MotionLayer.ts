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
/** Protetores das rodas e peças de baixo passam do sólido de colisão; o piso, que não anda com o carro, fica fora (m) */
const UNDERSIDE = 0.08;
/** Trânsito mais longe que isto da câmera fica com o movimento da paisagem; rodas, só nos mais próximos (m) */
const BOX_REACH = 110;
const WHEEL_REACH = 35;
/** Chave do carro do jogador em `SceneMotion`; as do trânsito são os índices deles */
const PLAYER_KEY = -1;
/** O pneu acaba isto acima do piso, para não levar o piso junto (m) */
const TIRE_LIFT = 0.006;
/** A borracha do modelo passa do raio da física, que é o do pneu já amassado pelo peso (m) */
const TIRE_BULGE = 0.02;
/** Sombras de carros mais longe que isto da câmera borram com o piso (m) */
const SHADOW_REACH = 30;
/** Chaves das rodas em `SceneMotion`: as do jogador e, a partir de uma por carro, as do trânsito */
const PLAYER_WHEELS = -10;
const TRAFFIC_WHEELS = 1000;
const UP = new THREE.Vector3(0, 1, 0);
/** O aro fica recuado em relação à lateral do pneu (m) */
const RIM_INSET = 0.05;

interface CarShape {
	readonly box: BoxShape;
	readonly wheel: WheelShape;
	/** O pneu inteiro, e tudo o que faz sombra, até o piso */
	readonly tire: BoxShape;
	readonly shadow: BoxShape;
}

function shapeOf({ physics }: VehicleDefinition): CarShape {
	const bounds = new THREE.Box3();
	const point = new THREE.Vector3();
	for (const hull of physics.hulls)
		for (let i = 0; i < hull.length; i += 3) bounds.expandByPoint(point.fromArray(hull, i));
	bounds.min.add(point.set(-SLACK, -UNDERSIDE, -MIRRORS));
	bounds.max.add(point.set(SLACK, SLACK, MIRRORS));
	const { wheelRadius: radius, treadWidth } = physics;
	const box = boxOf(bounds);
	bounds.min.y -= radius - UNDERSIDE;
	return {
		box,
		wheel: { radius: radius + TIRE_BULGE, width: treadWidth - RIM_INSET },
		tire: {
			center: new THREE.Vector3(0, (TIRE_BULGE + TIRE_LIFT) / 2, 0),
			half: new THREE.Vector3(
				radius + TIRE_BULGE,
				radius + (TIRE_BULGE - TIRE_LIFT) / 2,
				treadWidth / 2 + SLACK / 2,
			),
			round: true,
		},
		shadow: boxOf(bounds.expandByScalar(SLACK)),
	};
}

function boxOf(bounds: THREE.Box3): BoxShape {
	return {
		center: bounds.getCenter(new THREE.Vector3()),
		half: bounds.getSize(new THREE.Vector3()).multiplyScalar(0.5),
	};
}

/** Conta ao desfoque de movimento como a câmera, o carro do jogador e o trânsito se mexeram; atualizar depois deles */
export default class MotionLayer extends GameComponent {
	private readonly shapes = new WeakMap<VehicleDefinition, CarShape>();
	private readonly wheelPosition = new THREE.Vector3();
	private readonly wheelPose: { position: THREE.Vector3; quaternion: THREE.Quaternion } = {
		position: new THREE.Vector3(),
		quaternion: new THREE.Quaternion(),
	};
	private readonly steered = new THREE.Quaternion();
	private on = false;

	constructor(
		private readonly motion: SceneMotion,
		private readonly camera: THREE.PerspectiveCamera,
		private readonly player: Player,
		private readonly trafficLayer: TrafficLayer,
		private readonly sun: { readonly direction: THREE.Vector3 },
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
		motion.sharp = player.sparksMesh;
		const { box, wheel, tire, shadow } = this.shapeFor(player.getDefinition());
		motion.addBox(PLAYER_KEY, player.chassisPose, box);
		motion.addShadow(player.chassisPose, shadow, this.sun.direction);
		const { wheels } = player.getTelemetry();
		player.wheelPoses.forEach(({ worldPosition, worldQuaternion, steering }, i) => {
			this.addTire(PLAYER_WHEELS + i, worldPosition, player.chassisPose.quaternion, tire, steering);
			motion.addWheel(worldPosition, worldQuaternion, wheel, wheels[i].angularVelocity);
		});
		this.addTraffic();
	}

	/**
	 * Sem o giro: a borracha é lisa, e ele não se vê
	 * @param steering esterço (rad)
	 */
	private addTire(
		key: number,
		position: Readonly<THREE.Vector3>,
		quaternion: Readonly<THREE.Quaternion>,
		shape: BoxShape,
		steering = 0,
	): void {
		const { wheelPose, steered } = this;
		wheelPose.position.copy(position);
		wheelPose.quaternion.copy(quaternion).multiply(steered.setFromAxisAngle(UP, steering));
		this.motion.addBox(key, wheelPose, shape);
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
			const { box, wheel, tire, shadow } = this.shapeFor(definition);
			motion.addBox(i, pose, box);
			if (away < SHADOW_REACH) motion.addShadow(pose, shadow, this.sun.direction);
			if (away > WHEEL_REACH) return;
			const { wheelRadius } = definition.physics;
			definition.wheels.adjustments.forEach(({ position }, j) => {
				wheelPosition.set(position.x, wheelRadius - height, position.z).applyQuaternion(pose.quaternion);
				wheelPosition.add(pose.position);
				this.addTire(TRAFFIC_WHEELS + 4 * i + j, wheelPosition, pose.quaternion, tire);
				motion.addWheel(wheelPosition, pose.quaternion, wheel, car.speed / wheelRadius);
			});
		});
	}

	private shapeFor(definition: VehicleDefinition): CarShape {
		let shape = this.shapes.get(definition);
		if (!shape) this.shapes.set(definition, (shape = shapeOf(definition)));
		return shape;
	}
}
