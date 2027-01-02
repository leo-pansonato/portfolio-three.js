import * as THREE from "three";
import { VehicleDefinition } from "../data/vehicles/types";
import { PhysicsWorld } from "../physics/PhysicsWorld";
import VehicleManager from "../managers/VehicleManager";
import { brakeScrape } from "../vehicle/brakeScrape";
import { tireSlideSpeed } from "../vehicle/tireSlide";
import VehiclePhysics from "../vehicle/VehiclePhysics";
import BrakeGlow from "./BrakeGlow";
import BrakeSparks from "./BrakeSparks";
import type { ShadowCaster } from "./garage/CarShadows";
import LightCar, { LightCarModels } from "./LightCar";
import { createSurfaceSample, SurfaceProbe } from "../world/SurfaceProbe";
import TireMarks from "./TireMarks";
import TireSmoke from "./TireSmoke";
import { placeTunnelCar } from "./tunnelLight";
import { alignBody, alignWheel, camberTilt } from "./vehicleAlignment";
import VehicleDetails from "./VehicleDetails";

/** Deslize da borracha em que a marca começa e fica plena (m/s) */
const MARK_SLIDE = [0.6, 4] as const;
/** Calor que sai em vapor numa roda com fumaça densa (W) e fração dele abaixo da qual ela não se vê */
const DENSE_SMOKE_POWER = 45000;
const MIN_SMOKE = 0.01;
/** Baforadas por segundo e por roda: com fumaça densa parado, e o máximo em movimento */
const SMOKE_RATE = 26;
const MAX_SMOKE_RATE = 45;
/** Distância entre baforadas em movimento (m) */
const SMOKE_SPACING = 0.4;
/** Poeira em piso solto, medida como o vapor de mesma densidade: por m/s rolando acima do mínimo e por m/s de deslize (W) */
const DUST_MIN_SPEED = 3;
const DUST_ROLL_POWER = 2000;
const DUST_SLIDE_POWER = 3500;
const DUST_SPACING = 0.6;

/** Faíscas por segundo de um freio raspando por inteiro */
const SPARK_RATE = 1200;
/** Até onde vão a partir do disco (m): somem antes da metade do carro, a maioria logo ao sair */
const SPARK_REACH = [0.25, 2.1] as const;
/** Raio do disco sobre o da roda e distância do centro da roda, para fora, de onde a faísca sai pelos raios (m) */
const DISC_RADIUS = 0.5;
const SPARK_OFFSET = [0.05, 0.13] as const;
/** Parte do disco de onde as faíscas saem: ângulo a partir do ponto mais baixo, para trás (rad) */
const SPARK_ARC = [-Math.PI / 4, (3 * Math.PI) / 4] as const;

/** Pose visual de uma roda, interpolada entre os dois últimos passos */
export interface WheelPose {
	/** Conexão da suspensão no chassi (m, eixos locais) */
	connectionPoint: THREE.Vector3;
	worldPosition: THREE.Vector3;
	worldQuaternion: THREE.Quaternion;
	/** Esterço (rad) */
	steering: number;
	/** Cambagem, depois do esterço */
	tilt: THREE.Quaternion;
	/** Giro (rad) */
	rotation: number;
	isInContact: boolean;
	/** Comprimento da suspensão (m) */
	suspensionLength: number;
}

/** Varredura que troca o carro de luz pelo modelo: duração (s) e folga além dos para-choques (m) */
const SCAN_DURATION = 1.1;
const SCAN_MARGIN = 0.35;
/** Duração da varredura vista de perto (s) */
const CLOSE_UP_SCAN_DURATION = 3.2;

export interface Pose {
	readonly position: Readonly<THREE.Vector3>;
	readonly quaternion: Readonly<THREE.Quaternion>;
}

/**
 * O modelo completo toma o lugar do carro de luz por uma varredura ou de uma vez. A varredura de close é mais lenta e
 * parte da ponta do carro que a câmera mostra.
 */
export type ModelEntrance = "varredura" | "close-dianteiro" | "close-traseiro" | "direta";

function isCloseUp(entrance: ModelEntrance): boolean {
	return entrance === "close-dianteiro" || entrance === "close-traseiro";
}

/**
 * Distância do centro do carro ao plano da varredura, `time` s depois do começo (m), medida a partir da ponta de onde
 * ela sai; null quando acabou.
 * @param reach distância do centro ao começo e ao fim (m)
 */
export function scanDistance(entrance: ModelEntrance, time: number, reach: number): number | null {
	const closeUp = isCloseUp(entrance);
	const progress = time / (closeUp ? CLOSE_UP_SCAN_DURATION : SCAN_DURATION);
	if (progress >= 1) return null;
	// de perto, atravessa devagar o detalhe em cena e acelera depois dele
	return reach * (1 - 2 * (closeUp ? progress * progress : THREE.MathUtils.smoothstep(progress, 0, 1)));
}

/** Deixa os modelos prontos para desenhar; o veículo só troca de aparência quando isto termina */
export interface ModelPreparation {
	/** Resolve quando o modelo pode aparecer, e diz como; lista vazia avisa que não haverá modelo */
	prepare(objects: THREE.Object3D[]): Promise<ModelEntrance>;
}

/**
 * Meshes de chassi e rodas de um veículo: placeholder, carregamento do modelo,
 * pose interpolada por quadro e liberação na GPU. Só lê a física.
 */
export default class VehicleView {
	static readonly WHEEL_COUNT = 4;
	private static readonly AXIS_Y = new THREE.Vector3(0, 1, 0);
	private static readonly AXIS_Z = new THREE.Vector3(0, 0, 1);

	/** Mesh atual do chassi (placeholder até o modelo carregar) */
	mesh!: THREE.Object3D;
	private wheelMeshes: THREE.Object3D[] = [];
	private wheelPoses: WheelPose[] = [];
	private details: VehicleDetails | null = null;
	private readonly marks = new TireMarks(VehicleView.WHEEL_COUNT);
	private readonly smoke = new TireSmoke();
	private readonly sparks = new BrakeSparks();
	private readonly ground = createSurfaceSample();
	/** Fração de baforada acumulada por roda */
	private readonly smokeDebt = new Float32Array(VehicleView.WHEEL_COUNT);
	private readonly sparkDebt = new Float32Array(VehicleView.WHEEL_COUNT);
	private readonly carVelocity = new THREE.Vector3();
	private readonly sideways = new THREE.Vector3();
	private definition!: VehicleDefinition;
	private physics!: VehiclePhysics;
	/** Discos do modelo completo; null até ele aparecer */
	brakes: BrakeGlow | null = null;
	/** O que faz a sombra: o modelo completo ou, sem ele, o carro de luz; null se nada aparece */
	shadowCaster: ShadowCaster | null = null;
	/** Carro de luz na cena: antes do modelo completo e, por cima dele, durante a varredura */
	private light: LightCarModels | null = null;
	/** Tempo de varredura (s); null fora dela */
	private scanTime: number | null = null;
	private entrance: ModelEntrance = "varredura";
	/** Chamado quando o modelo completo termina de aparecer */
	onReveal: (() => void) | null = null;
	/** Troca o carro de luz pelo modelo sem varredura */
	reducedMotion = false;
	/** A câmera está na cabine */
	interior = false;
	/** Um modelo igual já está no lugar: o novo entra de uma vez, sem o carro de luz */
	standIn = false;
	private loadRequestId = 0;
	private retiredObjects: THREE.Object3D[] = [];

	private tempVector3 = new THREE.Vector3();
	private tempQuaternion = new THREE.Quaternion();
	private tempSteeringQuat = new THREE.Quaternion();
	private tempSpinQuat = new THREE.Quaternion();
	/** Pose do chassi interpolada entre os dois últimos passos */
	private renderPosition = new THREE.Vector3();
	private renderQuaternion = new THREE.Quaternion();
	/** Pose do chassi no quadro (+X à frente), sem os ajustes do modelo */
	readonly chassisPose: Pose = { position: this.renderPosition, quaternion: this.renderQuaternion };

	constructor(
		private readonly scene: THREE.Scene,
		private readonly physicsWorld: PhysicsWorld,
		private readonly surface: SurfaceProbe,
		private readonly vehicleManager: VehicleManager = new VehicleManager(),
		private readonly preparation: ModelPreparation | null = null,
		private readonly lightCar: LightCar | null = null,
	) {
		scene.add(this.marks.mesh, this.smoke.mesh, this.sparks.mesh);
	}

	/**
	 * Tira as meshes atuais da cena (liberadas no próximo `load`) e põe objetos vazios no lugar até o carregamento
	 */
	setVehicle(definition: VehicleDefinition, physics: VehiclePhysics): void {
		if (this.mesh) this.retireObjects([this.mesh, ...this.wheelMeshes]);
		this.hideLight();

		this.details = null;
		this.brakes = null;
		this.shadowCaster = null;
		this.mesh = new THREE.Object3D();
		this.wheelMeshes = Array.from({ length: VehicleView.WHEEL_COUNT }, () => new THREE.Object3D());
		this.refit(definition, physics);
	}

	/** O mesmo carro com outras peças ou ajustes: o modelo continua, e só as rodas e a altura mudam */
	refit(definition: VehicleDefinition, physics: VehiclePhysics): void {
		this.definition = definition;
		this.physics = physics;
		this.wheelPoses = definition.wheels.adjustments.map((wheel, i) => ({
			connectionPoint: new THREE.Vector3(wheel.position.x, wheel.position.y, wheel.position.z),
			worldPosition: new THREE.Vector3(),
			worldQuaternion: new THREE.Quaternion(),
			steering: 0,
			tilt: camberTilt(i, definition),
			rotation: 0,
			isInContact: false,
			suspensionLength: definition.physics.suspensionRestLength,
		}));
		// o PhysicsWorld sincroniza o placeholder com o chassi
		this.physicsWorld.addEntity(physics.chassisBody, this.mesh);
	}

	/**
	 * Carrega o modelo do veículo atual; um carregamento superado por outro é descartado.
	 * As meshes anteriores são liberadas depois de o novo carregamento reservar seus modelos,
	 * para que modelos comuns aos dois veículos continuem na GPU.
	 */
	async load(): Promise<void> {
		const definition = this.definition;
		try {
			const requestId = ++this.loadRequestId;
			if (!this.standIn) void this.showLight(requestId);
			const loading = this.vehicleManager.loadVehicle(definition, VehicleView.WHEEL_COUNT);
			this.releaseObjects(this.retiredObjects);
			this.retiredObjects = [];
			const vehicleModels = await loading;
			if (vehicleModels.isFallback && (await this.lightCar?.load(definition))) {
				// o carro de luz é melhor que uma caixa: ele fica, dirigível, no lugar do modelo que não veio
				this.releaseObjects([vehicleModels.body, ...vehicleModels.wheels]);
				if (this.standIn && requestId === this.loadRequestId) {
					this.standIn = false;
					void this.showLight(requestId);
				}
				await this.preparation?.prepare([]);
				return;
			}
			// as luzes trocam materiais: antes de compilar os shaders
			const details = new VehicleDetails(vehicleModels.body, definition.body.gauges);
			const brakes = new BrakeGlow(vehicleModels.wheels);
			const entrance = await this.preparation?.prepare([vehicleModels.body, ...vehicleModels.wheels]);

			if (requestId !== this.loadRequestId) {
				this.releaseObjects([vehicleModels.body, ...vehicleModels.wheels]);
				return;
			}

			this.releaseObjects([this.mesh, ...this.wheelMeshes]);
			this.mesh = vehicleModels.body;
			this.wheelMeshes = vehicleModels.wheels;
			this.scene.add(this.mesh, ...this.wheelMeshes);
			this.details = details;
			this.brakes = brakes;
			this.shadowCaster = { objects: [this.mesh, ...this.wheelMeshes], pose: this.chassisPose };
			if (entrance === "direta" || this.standIn) this.finishReveal();
			else this.revealModel(entrance);
		} catch (error) {
			console.error(`Erro ao carregar veículo ${definition.body.modelPath}:`, error);
		}
	}

	/** Mostra o carro de luz até o modelo completo ficar pronto */
	private async showLight(requestId: number): Promise<void> {
		const light = await this.lightCar?.load(this.definition);
		if (!light || requestId !== this.loadRequestId || this.details) return;
		this.light = light;
		this.scene.add(light.body, ...light.wheels);
		this.shadowCaster = { objects: [light.body, ...light.wheels], pose: this.chassisPose };
	}

	/** O modelo completo está na cena e a varredura acabou */
	get isComplete(): boolean {
		return this.details !== null && this.light === null;
	}

	/** Pose de cada roda neste quadro */
	get wheels(): readonly Readonly<WheelPose>[] {
		return this.wheelPoses;
	}

	/** Faíscas dos freios, que o desfoque de movimento não pode borrar */
	get sparksMesh(): BrakeSparks["mesh"] {
		return this.sparks.mesh;
	}

	/** Cobre o modelo completo com o carro de luz, o único que aparece na madrugada; desfaz com `revealModel` */
	async turnToLight(): Promise<void> {
		const requestId = this.loadRequestId;
		const light = await this.lightCar?.load(this.definition);
		if (!light || this.light || requestId !== this.loadRequestId) return;
		this.light = light;
		this.scene.add(light.body, ...light.wheels);
	}

	/** Varredura que devolve o modelo completo depois de `turnToLight` */
	revealModel(entrance: ModelEntrance = "varredura"): void {
		if (!this.details) return;
		this.entrance = entrance;
		if (!this.light || this.reducedMotion) this.finishReveal();
		else this.scanTime = 0;
	}

	/** O zero do mundo andou (m) */
	shiftOrigin(x: number, z: number): void {
		for (const effect of [this.marks, this.smoke, this.sparks]) effect.shiftOrigin(x, z);
	}

	/** Apaga marcas, fumaça e faíscas que ficaram no mundo */
	clearEffects(): void {
		for (const effect of [this.marks, this.smoke, this.sparks]) effect.clear();
	}

	/** Luzes de freio com o pedal solto (0–1), só no visual */
	set brakeLightShow(level: number) {
		if (this.details) this.details.brakeLightShow = level;
	}

	private hideLight(): void {
		if (!this.light) return;
		for (const object of [this.light.body, ...this.light.wheels]) object.removeFromParent();
		this.light = null;
		this.scanTime = null;
		this.lightCar?.setScan(null, this.tempVector3, this.renderPosition);
	}

	private finishReveal(): void {
		this.hideLight();
		this.details?.ignite();
		this.onReveal?.();
	}

	/** Avança a varredura que troca o carro de luz pelo modelo completo */
	private updateScan(deltaTime: number): void {
		if (this.scanTime === null) return;
		this.scanTime += deltaTime;
		const reach = this.definition.physics.size.x / 2 + SCAN_MARGIN;
		const distance = scanDistance(this.entrance, this.scanTime, reach);
		if (distance === null) {
			this.finishReveal();
			return;
		}
		const side = this.entrance === "close-traseiro" ? -1 : 1;
		this.lightCar!.setScan(
			distance,
			this.tempVector3.set(side, 0, 0).applyQuaternion(this.renderQuaternion),
			this.renderPosition,
			isCloseUp(this.entrance),
		);
	}

	/** Não desenha o modelo carregado */
	set hidden(hidden: boolean) {
		for (const object of [this.mesh, ...this.wheelMeshes]) if (object) object.visible = !hidden;
	}

	/** Aplica a pose interpolada e a telemetria da física às meshes (por quadro; `deltaTime` em s) */
	update(deltaTime: number): void {
		this.physicsWorld.getInterpolatedPose(this.physics.chassisBody, this.renderPosition, this.renderQuaternion);
		this.updateWheelPoses(this.physicsWorld.getInterpolationAlpha());
		this.updateChassisMesh();
		this.updateWheelMeshes();
		this.updateScan(deltaTime);
		if (this.details) this.details.seenFromInside = this.interior;
		placeTunnelCar(this.renderPosition, this.renderQuaternion, this.definition.physics.size);
		const steering = 0.5 * (this.wheelPoses[0].steering + this.wheelPoses[1].steering);
		this.details?.update(this.physics.telemetry, steering, deltaTime);
		this.brakes?.update(this.physics.telemetry.wheels, deltaTime);
		this.updateTireEffects(deltaTime);
		this.updateBrakeSparks(deltaTime);
	}

	/** Solta faíscas do disco que freia já superaquecido */
	private updateBrakeSparks(deltaTime: number): void {
		const { telemetry } = this.physics;
		const velocity = this.carVelocity
			.set(telemetry.forwardSpeed, 0, telemetry.lateralSpeed)
			.applyQuaternion(this.renderQuaternion);
		this.sparks.update(velocity, deltaTime);
		const radius = DISC_RADIUS * this.definition.physics.wheelRadius;
		for (let i = 0; i < this.wheelPoses.length; i++) {
			const wheel = telemetry.wheels[i];
			const scrape = brakeScrape(wheel);
			this.sparkDebt[i] = scrape > 0 ? this.sparkDebt[i] + SPARK_RATE * scrape * deltaTime : 0;
			if (this.sparkDebt[i] < 1) continue;

			const { connectionPoint, worldPosition, steering } = this.wheelPoses[i];
			if (!this.surface.sample(worldPosition.x, worldPosition.z, worldPosition.y, this.ground)) continue;
			const forward = this.tempVector3
				.set(Math.cos(steering), 0, -Math.sin(steering))
				.applyQuaternion(this.renderQuaternion);
			const outward = this.sideways
				.set(Math.sin(steering), 0, Math.cos(steering))
				.multiplyScalar(Math.sign(connectionPoint.z))
				.applyQuaternion(this.renderQuaternion);
			const rim = wheel.angularVelocity * radius;
			for (; this.sparkDebt[i] >= 1; this.sparkDebt[i]--) {
				// de qualquer ponto da metade de trás e de baixo do disco: ângulo a partir do chão, para trás
				const angle = SPARK_ARC[0] + (SPARK_ARC[1] - SPARK_ARC[0]) * Math.random();
				const back = radius * Math.sin(angle);
				const down = radius * Math.cos(angle);
				const offset = THREE.MathUtils.lerp(SPARK_OFFSET[0], SPARK_OFFSET[1], Math.random());
				// a maioria segue o jato; poucas se espalham
				const spread = Math.random() ** 3;
				// segue a borda do disco, e o ar empurra todas para trás
				const along = -rim * (0.6 + 0.4 * Math.cos(angle)) * (1 - 0.7 * spread * Math.random());
				const up = 0.3 * rim * Math.sin(angle) + (Math.random() - 0.35) * (0.8 + 4 * spread);
				const out = 0.8 + 1.2 * Math.random() + 3 * spread;
				this.sparks.emit(
					worldPosition.x - back * forward.x + offset * outward.x,
					worldPosition.y - back * forward.y + offset * outward.y - down,
					worldPosition.z - back * forward.z + offset * outward.z,
					this.ground,
					velocity.x + along * forward.x + out * outward.x,
					velocity.y + along * forward.y + up,
					velocity.z + along * forward.z + out * outward.z,
					THREE.MathUtils.lerp(SPARK_REACH[0], SPARK_REACH[1], Math.random() ** 2),
				);
			}
		}
	}

	/** Marca o piso e solta fumaça onde a borracha desliza; em piso solto, deixa sulco e levanta poeira */
	private updateTireEffects(deltaTime: number): void {
		const { telemetry } = this.physics;
		const { wheelRadius } = this.definition.physics;
		const { lerp, smoothstep } = THREE.MathUtils;
		const ground = this.ground;
		this.smoke.update(deltaTime);
		for (let i = 0; i < this.wheelPoses.length; i++) {
			const { worldPosition, steering } = this.wheelPoses[i];
			const { angularVelocity, inContact, surfaceLooseness, vaporPower } = telemetry.wheels[i];
			const slide = tireSlideSpeed(telemetry, i, wheelRadius);
			const forward = this.tempVector3
				.set(Math.cos(steering), 0, -Math.sin(steering))
				.applyQuaternion(this.renderQuaternion);
			const length = Math.hypot(forward.x, forward.z) || 1;
			forward.multiplyScalar(1 / length);
			const onGround =
				this.surface.sample(worldPosition.x, worldPosition.z, worldPosition.y, ground) && inContact;
			// a borracha só marca o asfalto deslizando; o piso solto afunda sob qualquer roda
			const rubber = 0.85 * smoothstep(slide, MARK_SLIDE[0], MARK_SLIDE[1]);
			const mark = onGround ? lerp(rubber, 0.6 + 0.4 * rubber, surfaceLooseness) : 0;
			this.marks.update(i, worldPosition.x, worldPosition.z, ground, forward.x, forward.z, mark);

			// rolando, só as rodas de trás: a poeira das da frente ficaria dentro dela
			const rolling = i >= 2 ? Math.max(0, telemetry.speed - DUST_MIN_SPEED) * DUST_ROLL_POWER : 0;
			const dustPower = onGround ? surfaceLooseness * (rolling + slide * DUST_SLIDE_POWER) : 0;
			const power = Math.min(DENSE_SMOKE_POWER, vaporPower + dustPower);
			const dust = power > 0 ? dustPower / (vaporPower + dustPower) : 0;
			const density = power / DENSE_SMOKE_POWER;
			// em movimento, baforadas próximas o bastante para se fundirem num rastro
			const spacing = lerp(SMOKE_SPACING, DUST_SPACING, dust);
			const rate =
				density > MIN_SMOKE
					? Math.min(MAX_SMOKE_RATE, Math.max(SMOKE_RATE * Math.sqrt(density), telemetry.speed / spacing))
					: 0;
			this.smokeDebt[i] = rate > 0 ? this.smokeDebt[i] + rate * deltaTime : 0;
			for (; this.smokeDebt[i] >= 1; this.smokeDebt[i]--) {
				// a banda de rodagem arremessa a fumaça para trás da roda; o carro arrasta um pouco dela
				const along = -0.12 * angularVelocity * wheelRadius + 0.25 * telemetry.forwardSpeed;
				this.smoke.emit(
					worldPosition.x - 0.15 * forward.x,
					worldPosition.z - 0.15 * forward.z,
					ground,
					along * forward.x + (Math.random() - 0.5) * 1.2,
					0.3 + Math.random() * 0.6,
					along * forward.z + (Math.random() - 0.5) * 1.2,
					power / rate,
					dust,
				);
			}
		}
	}

	/** Suspensão, esterço e giro de cada roda interpolados por alpha (0–1) */
	private updateWheelPoses(alpha: number): void {
		for (let i = 0; i < this.wheelPoses.length; i++) {
			const pose = this.wheelPoses[i];
			const previous = this.physics.wheels[i];

			pose.isInContact = this.physics.wheelIsInContact(i);
			pose.suspensionLength = THREE.MathUtils.lerp(
				previous.previousSuspensionLength,
				this.physics.wheelSuspensionLength(i),
				alpha,
			);
			pose.steering = THREE.MathUtils.lerp(previous.previousSteering, this.physics.wheelSteering(i), alpha);
			pose.rotation = THREE.MathUtils.lerp(previous.previousRotation, this.physics.wheelRotation(i), alpha);

			this.calculateWheelWorldTransform(pose);
		}
	}

	private calculateWheelWorldTransform(pose: WheelPose): void {
		const chassisPos = this.renderPosition;
		this.tempQuaternion.copy(this.renderQuaternion);

		this.tempVector3.copy(pose.connectionPoint);
		this.tempVector3.y -= pose.suspensionLength;

		this.tempVector3.applyQuaternion(this.tempQuaternion);
		this.tempVector3.x += chassisPos.x;
		this.tempVector3.y += chassisPos.y;
		this.tempVector3.z += chassisPos.z;

		pose.worldPosition.copy(this.tempVector3);

		this.tempSteeringQuat.setFromAxisAngle(VehicleView.AXIS_Y, pose.steering);
		this.tempSpinQuat.setFromAxisAngle(VehicleView.AXIS_Z, -pose.rotation);

		pose.worldQuaternion.copy(this.tempQuaternion);
		pose.worldQuaternion.multiply(this.tempSteeringQuat).multiply(pose.tilt);
		pose.worldQuaternion.multiply(this.tempSpinQuat);
	}

	private updateChassisMesh(): void {
		// também o objeto vazio do carregamento: a câmera mira a mesh e pularia na troca se o ajuste só valesse depois
		alignBody(this.mesh, this.renderPosition, this.renderQuaternion, this.definition.body);
		if (this.light) {
			alignBody(this.light.body, this.renderPosition, this.renderQuaternion, this.definition.body);
		}
	}

	private updateWheelMeshes(): void {
		for (let i = 0; i < this.wheelPoses.length; i++) {
			const pose = this.wheelPoses[i];
			const adjustments = this.definition.wheels.adjustments[i] ?? null;
			alignWheel(i, this.wheelMeshes[i], pose.worldPosition, pose.worldQuaternion, adjustments);
			if (this.light) {
				alignWheel(i, this.light.wheels[i], pose.worldPosition, pose.worldQuaternion, adjustments);
			}
		}
	}

	private retireObjects(objects: THREE.Object3D[]): void {
		for (const object of objects) {
			object.removeFromParent();
			this.retiredObjects.push(object);
		}
	}

	/** Remove objetos da cena e libera geometrias, materiais e texturas que não pertencem ao cache de modelos */
	private releaseObjects(objects: THREE.Object3D[]): void {
		this.vehicleManager.releaseObjects(objects);
	}
}
