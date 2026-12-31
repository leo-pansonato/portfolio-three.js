import { Matrix4, Quaternion, Vector3 } from "three";
import { TRAFFIC_MODELS } from "../../data/traffic/trafficCars";
import { PhysicsBody, PhysicsWorld, PoseTarget } from "../../physics/PhysicsWorld";
import { createRoadPose, locateOnRoad, placeOnRoad } from "../../world/road/roadPlace";
import type RoadWorld from "../../world/RoadWorld";
import TrafficFlow, { TrafficCar } from "./TrafficFlow";

/** Onde ficam os corpos sem carro na pista (m) */
const PARKED = { x: 0, y: -500, z: 0 };
const ZERO = { x: 0, y: 0, z: 0 };

interface TrafficBody {
	readonly car: TrafficCar;
	readonly body: PhysicsBody;
	/** Interpolada */
	readonly pose: PoseTarget;
	/** O carro estava na pista no último passo */
	present: boolean;
}

/**
 * Trânsito no mundo físico: conduz os corpos pela via e, quando o jogador acerta um, entrega-o à física. Dono dos corpos.
 */
export default class Traffic {
	readonly flow: TrafficFlow;
	readonly driver = { along: 0, offset: 0, speed: 0 };
	private readonly entries: readonly TrafficBody[];
	private readonly road = createRoadPose();
	private readonly place = { along: 0, offset: 0 };
	private readonly position = new Vector3();
	private readonly velocity = new Vector3();
	private readonly rotation = new Quaternion();
	private readonly basis = new Matrix4();
	private readonly axes = [new Vector3(), new Vector3(), new Vector3()] as const;
	private readonly beforeStep = (dt: number) => this.step(dt);

	constructor(
		private readonly physicsWorld: PhysicsWorld,
		private readonly world: RoadWorld,
		count: number,
		seed: number,
		private readonly driverBody: () => PhysicsBody,
	) {
		this.flow = new TrafficFlow(count, world.shape.lanes, seed);
		this.entries = this.flow.cars.map((car) => ({
			car,
			body: this.createBody(car.model),
			pose: { position: new Vector3(0, PARKED.y, 0), quaternion: new Quaternion() },
			present: false,
		}));
		for (const { body, pose } of this.entries) physicsWorld.addEntity(body, pose);
		this.reset();
		physicsWorld.addPreStepCallback(this.beforeStep);
	}

	/** Pose interpolada de cada carro, na ordem de `flow.cars` */
	poseOf(index: number): Readonly<PoseTarget> {
		return this.entries[index].pose;
	}

	/** Recomeça com outros carros em volta do jogador */
	reset(): void {
		this.locateDriver();
		this.flow.reset(this.driver);
	}

	/** Abre espaço onde o jogador acabou de reaparecer */
	clearAround(): void {
		this.locateDriver();
		this.flow.clearAround(this.driver.along);
	}

	/**
	 * Depois da física de cada quadro: solta quem o jogador atingiu
	 * @returns quantos foram atingidos agora
	 */
	collectHits(): number {
		const driver = this.driverBody();
		let hits = 0;
		for (let i = 0; i < this.physicsWorld.contactEventCount(); i++) {
			const { bodyA, bodyB } = this.physicsWorld.getContactEvent(i);
			const other = bodyA === driver ? bodyB : bodyB === driver ? bodyA : null;
			if (!other) continue;
			for (const { car, body } of this.entries) {
				if (body !== other || car.loose) continue;
				car.loose = true;
				hits++;
			}
		}
		return hits;
	}

	dispose(): void {
		this.physicsWorld.removePreStepCallback(this.beforeStep);
		for (const { body } of this.entries) this.physicsWorld.removeRigidBody(body);
	}

	private createBody(model: number): PhysicsBody {
		const { size, mass } = TRAFFIC_MODELS[model].definition.physics;
		const body = this.physicsWorld.createRigidBody({
			type: "dynamic",
			position: PARKED,
			linearDamping: 0.1,
			angularDamping: 0.6,
		});
		this.physicsWorld.createCollider(
			{
				shape: "cuboid",
				halfExtents: { x: size.x / 2, y: size.y / 2, z: size.z / 2 },
				density: mass / (size.x * size.y * size.z),
				friction: 0.5,
				restitution: 0.05,
			},
			body,
		);
		return body;
	}

	private locateDriver(): void {
		const body = this.driverBody();
		const { origin, path } = this.world;
		const { x, z } = body.getPosition(this.position);
		locateOnRoad(path, x + origin.x, z + origin.z, this.driver);
		const row = 4 * Math.max(0, Math.min(path.rows - 1, Math.round(this.driver.along / 2)));
		const velocity = body.getLinearVelocity(this.velocity);
		this.driver.speed = velocity.x * path.axis[row + 3] - velocity.z * path.axis[row + 2];
	}

	private step(dt: number): void {
		this.locateDriver();
		this.flow.step(dt, this.driver);
		for (const entry of this.entries) this.move(entry);
	}

	private move(entry: TrafficBody): void {
		const { car, body } = entry;
		const entered = car.active && !entry.present;
		entry.present = car.active;
		if (!car.active) {
			// todo passo: um corpo dinâmico parado no ar cairia
			body.setPosition(PARKED);
			body.setLinearVelocity(ZERO);
			return;
		}
		if (car.loose) {
			const { origin, path } = this.world;
			const { x, z } = body.getPosition(this.position);
			locateOnRoad(path, x + origin.x, z + origin.z, this.place);
			car.along = this.place.along;
			car.offset = this.place.offset;
			car.speed = body.getLinearVelocity(this.velocity).length();
			return;
		}

		const { position, forward, right } = this.road;
		placeOnRoad(this.world.path, car.along, car.offset, this.road);
		const [front, up, side] = this.axes;
		front.copy(forward as Vector3);
		side.copy(right as Vector3);
		up.crossVectors(side, front).normalize();
		side.crossVectors(front, up);
		this.rotation.setFromRotationMatrix(this.basis.makeBasis(front, up, side));
		const { height } = TRAFFIC_MODELS[car.model];
		this.position.copy(position as Vector3).addScaledVector(up, height);
		this.position.x -= this.world.origin.x;
		this.position.z -= this.world.origin.z;
		body.setPosition(this.position);
		body.setRotation(this.rotation);
		body.setLinearVelocity(front.multiplyScalar(car.speed));
		body.setAngularVelocity(ZERO);
		if (entered) this.physicsWorld.resetInterpolation(body);
	}
}
