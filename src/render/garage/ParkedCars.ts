import * as THREE from "three";
import { AxleSuspensionConfig, VehicleDefinition } from "../../data/vehicles/types";
import VehicleManager, { LoadedVehicle } from "../../managers/VehicleManager";
import { PhysicsBody, PhysicsWorld } from "../../physics/PhysicsWorld";
import { STANDARD_GRAVITY } from "../../vehicle/VehicleTelemetry";
import BrakeGlow from "../BrakeGlow";
import { alignBody, alignWheel, camberTilt } from "../vehicleAlignment";
import VehicleDetails from "../VehicleDetails";
import type { Pose } from "../VehicleView";
import type { ShadowCaster } from "./CarShadows";

/** Altura do centro do chassi com o carro parado sobre as quatro molas (m) */
export function restHeight({ physics, suspension }: VehicleDefinition): number {
	const { mass, wheelRadius, suspensionRestLength } = physics;
	// a média dos dois eixos
	const axle = ({ spring, drop }: AxleSuspensionConfig) =>
		suspensionRestLength - drop - (mass * STANDARD_GRAVITY) / (4 * suspension.springRate * spring);
	return wheelRadius + (axle(suspension.axles.front) + axle(suspension.axles.rear)) / 2;
}

/** Carro parado numa vaga: só a aparência e um corpo que não se move */
interface ParkedCar {
	readonly id: string;
	definition: VehicleDefinition;
	readonly pose: Pose;
	/** null até o modelo ficar pronto */
	model: LoadedVehicle | null;
	/** Carroceria e rodas; outra lista quando mudam de lugar entre si */
	objects: readonly THREE.Object3D[];
	body: PhysicsBody | null;
	/** Aparece: o do jogador, ligado, pode estar na mesma vaga */
	shown: boolean;
}

/** Os carros do jogador que não estão em uso, cada um na vaga dele, virados para +X */
export default class ParkedCars {
	private readonly cars: (ParkedCar | null)[];

	/**
	 * @param bays centro de cada vaga no eixo Z (m)
	 * @param turn resolve quando é a vez destes carros: o carro em uso carrega antes
	 * @param prepare deixa os objetos prontos para desenhar
	 */
	constructor(
		private readonly scene: THREE.Scene,
		private readonly physicsWorld: PhysicsWorld,
		private readonly vehicleManager: VehicleManager,
		private readonly turn: Promise<void>,
		private readonly prepare: (objects: THREE.Object3D[]) => Promise<void>,
		private readonly bays: readonly number[],
	) {
		this.cars = bays.map(() => null);
	}

	/** Põe estes carros nas vagas; os que já estavam lá ficam */
	set(definitions: readonly ({ readonly id: string; readonly definition: VehicleDefinition } | null)[]): void {
		for (let bay = 0; bay < this.bays.length; bay++) {
			const next = definitions[bay] ?? null;
			const car = this.cars[bay];
			if (car && car.id === next?.id) {
				// peças novas mudam no máximo a altura e a inclinação das rodas
				car.definition = next.definition;
				this.place(car, bay);
				continue;
			}
			this.remove(bay);
			if (next) void this.park(bay, next.id, next.definition);
		}
	}

	private async park(bay: number, id: string, definition: VehicleDefinition): Promise<void> {
		const pose = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
		const car: ParkedCar = { id, definition, pose, model: null, objects: [], body: null, shown: false };
		this.cars[bay] = car;
		this.place(car, bay);
		await this.turn;
		if (this.cars[bay] !== car) return;
		const model = await this.vehicleManager.loadVehicle(definition);
		const objects = [model.body, ...model.wheels];
		// luzes apagadas e discos frios: materiais próprios, como os do carro em uso
		new VehicleDetails(model.body, definition.body.gauges);
		new BrakeGlow(model.wheels);
		await this.prepare(objects);
		if (this.cars[bay] !== car) {
			this.vehicleManager.releaseObjects(objects);
			return;
		}
		car.model = model;
		this.place(car, bay);
		for (const object of objects) object.visible = car.shown;
		this.scene.add(...objects);
	}

	private place(car: ParkedCar, bay: number): void {
		const { definition, pose, model, body } = car;
		pose.position.set(0, restHeight(definition), this.bays[bay]);
		body?.setPosition(pose.position);
		if (!model) return;
		car.objects = [model.body, ...model.wheels];
		alignBody(model.body, pose.position, pose.quaternion, definition.body);
		model.wheels.forEach((wheel, i) => {
			const adjustments = definition.wheels.adjustments[i];
			const { x, z } = adjustments.position;
			const center = new THREE.Vector3(x, definition.physics.wheelRadius, this.bays[bay] + z);
			// parado e sem girar, a vaga tem a orientação do mundo
			alignWheel(i, wheel, center, camberTilt(i, definition), adjustments);
		});
	}

	/** O carro que aparece na vaga; null se não há */
	at(bay: number): ShadowCaster | null {
		const car = this.cars[bay];
		return car?.shown && car.model ? car : null;
	}

	/** O modelo da vaga já pode aparecer; a caixa que entra no lugar de um modelo que falhou não conta */
	isLoaded(bay: number): boolean {
		return this.cars[bay]?.model?.isFallback === false;
	}

	/** Mostra ou esconde o carro de uma vaga */
	show(bay: number, shown: boolean): void {
		const car = this.cars[bay];
		if (!car || car.shown === shown) return;
		car.shown = shown;
		if (car.model) for (const object of [car.model.body, ...car.model.wheels]) object.visible = shown;
	}

	/** O carro da vaga segura quem bate nele; sem isto, o do jogador pode ocupar o mesmo lugar */
	setSolid(bay: number, solid: boolean): void {
		const car = this.cars[bay];
		if (!car || solid === (car.body !== null)) return;
		if (car.body) {
			this.physicsWorld.removeRigidBody(car.body);
			car.body = null;
			return;
		}
		const body = this.physicsWorld.createRigidBody({ type: "static", position: car.pose.position });
		for (const points of car.definition.physics.hulls)
			this.physicsWorld.createCollider({ shape: "convex", points }, body);
		car.body = body;
	}

	private remove(bay: number): void {
		const car = this.cars[bay];
		if (!car) return;
		this.setSolid(bay, false);
		this.cars[bay] = null;
		if (car.model) this.vehicleManager.releaseObjects([car.model.body, ...car.model.wheels]);
	}

	dispose(): void {
		this.set([]);
	}
}
