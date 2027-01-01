import { atan2, cos, hypot, sin } from "../core/math";
import * as THREE from "three";
import { copyMaterial, MutableMaterial, SURFACES } from "../data/surfaces";
import { VehicleDefinition } from "../data/vehicles/types";
import { createRaycastHit, PhysicsBody, PhysicsWorld, QuatLike, RaycastHit, Vec3Like } from "../physics/PhysicsWorld";
import { createSurfaceSample, SurfaceProbe } from "../world/SurfaceProbe";
import { alignmentGrip } from "./alignment";
import { aerodynamicDownforce, aerodynamicDragImpulse } from "./aerodynamics";
import BrakeHeat from "./BrakeHeat";
import Driveline, { DrivelineCommands } from "./Driveline";
import { RAD_PER_SECOND_TO_RPM } from "./Engine";
import { surfaceContact } from "./surfaceContact";
import Suspension from "./Suspension";
import Tire from "./Tire";
import TireHeat from "./TireHeat";
import { tireSlideSpeed } from "./tireSlide";
import { VehicleCommands } from "./VehicleControl";
import { VehicleState } from "./VehicleState";
import { createVehicleTelemetry, createWheelTelemetry, STANDARD_GRAVITY, VehicleTelemetry } from "./VehicleTelemetry";
import WheelDynamics, {
	createWheelState,
	createWheelStep,
	WheelState,
	WheelStep,
	WheelStepInput,
} from "./WheelDynamics";

/**
 * Força de contato do chassi (N) a partir da qual o PhysicsWorld reporta o contato (impactos e raspagens);
 * 2,5 N·s num passo de 1/60 s, o bastante para uma raspagem sumir aos poucos
 */
const CHASSIS_CONTACT_FORCE_THRESHOLD = 150;

/**
 * Quanto a lataria amassa no apoio (m): alargado assim, ele segura o giro do carro que rola. Com isto, um capotamento
 * perde velocidade e para como os de teste, em vez de rolar feito um objeto rígido.
 */
const BODY_CRUSH = 0.15;

/**
 * Diferença (m) até a qual o raio e a consulta do piso são o mesmo chão, visto pelo colisor e pela função: vale o raio.
 * Acima dela, vale o que estiver mais perto da roda.
 */
const SAME_SURFACE_TOLERANCE = 0.001;

/** Valores de uma roda no passo anterior, para a interpolação visual */
export interface WheelStepState {
	/** Comprimento da suspensão (m) */
	previousSuspensionLength: number;
	/** Esterço (rad) */
	previousSteering: number;
	/** Giro acumulado (rad) */
	previousRotation: number;
}

/** Estado dinâmico do chassi no mundo (m, m/s, rad/s) */
export interface ChassisState {
	position: Vec3Like;
	rotation: QuatLike;
	linearVelocity: Vec3Like;
	angularVelocity: Vec3Like;
}

/** 1 nas rodas da direita, −1 nas da esquerda */
const sideOf = (wheel: number) => (wheel % 2 === 1 ? 1 : -1);

/**
 * Física de um veículo sobre o corpo rígido (ADR-0003): chassi (corpo dinâmico + cuboid), suspensão por roda
 * (piso pelo SurfaceProbe e objetos por raio no PhysicsWorld, impulso no ponto de fixação) e pneus próprios (WheelDynamics: roda com inércia e
 * curva de Pacejka, impulso no ponto de contato, nos eixos da roda projetados no plano de contato) acoplados ao trem
 * de força (Driveline: motor, embreagem ou conversor, câmbio e diferenciais).
 * Rodas 0/1 dianteiras (esterçam), 2/3 traseiras. Dono do chassi; `destroy()` o remove do mundo.
 * Eixos do chassi (ADR-0002): frente +X, cima +Y, direita +Z; THREE só para matemática.
 */
export default class VehiclePhysics {
	readonly chassisBody: PhysicsBody;
	readonly wheels: WheelStepState[] = [];
	readonly telemetry: VehicleTelemetry = createVehicleTelemetry();
	readonly suspension: Suspension;
	readonly tire: Tire;
	/** Estado de cada roda (velocidade angular, giro, escorregamento, forças do pneu) */
	readonly wheelStates: WheelState[] = [];
	readonly driveline: Driveline;

	private readonly tireHeat: TireHeat[] = [];
	private readonly brakeHeat: BrakeHeat[] = [];
	private readonly wheelDynamics: WheelDynamics;
	/** Passo de cada roda (preparado e resolvido a cada passo de física) */
	private readonly wheelSteps: WheelStep[] = [];
	/** Pontos de fixação da suspensão (m, eixos locais do chassi) */
	private readonly connectionPoints: THREE.Vector3[] = [];
	private readonly hits: RaycastHit[] = [];
	private readonly surfaceHit = createRaycastHit();
	private readonly surfaceSample = createSurfaceSample();
	/** Material do piso sob cada roda */
	private readonly wheelSurface: MutableMaterial[] = [];
	/** Rodas que recebem o torque do motor */
	private readonly driven: boolean[] = [];
	/** Esterço por roda (rad) */
	private readonly steering: number[] = [];
	/** Torque máximo de freio por roda (N·m) */
	private readonly brakeTorques: number[] = [];
	/** Comandos do trem de força do passo */
	private readonly drivelineCommands: DrivelineCommands = {
		throttle: 0,
		torqueMultiplier: 1,
		gearRatio: 0,
		clutchTorque: 0,
		converterCoupling: 0,
	};
	/** Inércias do chassi em rolagem (eixo X) e arfagem (eixo Z), as de uma caixa uniforme do tamanho dele (kg·m²) */
	private readonly rollInertia: number;
	private readonly pitchInertia: number;
	/** Comprimentos da suspensão do último passo valem para o estado atual (falso após escrever o estado do chassi) */
	private suspensionLengthsValid = false;
	private readonly stepInput: WheelStepInput = {
		longitudinalSpeed: 0,
		lateralSpeed: 0,
		longitudinalDrift: 0,
		lateralDrift: 0,
		normalLoad: 0,
		grip: 1,
		driveTorque: 0,
		brakeTorque: 0,
		inertia: 0,
		longitudinalContactMass: 0,
		lateralContactMass: 0,
	};
	private tempVector3 = new THREE.Vector3();
	private tempVelocity = new THREE.Vector3();
	private tempAngularVelocity = new THREE.Vector3();
	private tempQuaternion = new THREE.Quaternion();
	private tempRight = new THREE.Vector3();
	private tempImpulse = new THREE.Vector3();
	private tempPosition = new THREE.Vector3();
	private tempHardPoint = new THREE.Vector3();
	private tempDirection = new THREE.Vector3();
	private tempPointVelocity = new THREE.Vector3();
	private tempGroundVelocity = new THREE.Vector3();
	private tempNormal = new THREE.Vector3();
	/** Frente e direita de cada roda no plano de contato, no último passo (unitárias, mundo) */
	private readonly wheelForward: THREE.Vector3[] = [];
	private readonly wheelRight: THREE.Vector3[] = [];
	private previousVelocity = new THREE.Vector3();
	private hasPreviousVelocity = false;
	private readonly previousPosition = new THREE.Vector3();
	private hasPreviousPosition = false;
	private readonly tempDrift = new THREE.Vector3();

	/** Onde o carro nasce (m) */
	static readonly START_POSITION: Readonly<Vec3Like> = { x: 0, y: 1, z: 3 };
	static readonly LOCAL_FORWARD = new THREE.Vector3(1, 0, 0);
	static readonly LOCAL_DOWN = new THREE.Vector3(0, -1, 0);
	static readonly LOCAL_RIGHT = new THREE.Vector3(0, 0, 1);

	constructor(
		private readonly physicsWorld: PhysicsWorld,
		private readonly surface: SurfaceProbe,
		private readonly definition: VehicleDefinition,
	) {
		const physicsData = definition.physics;
		const chassisSize = physicsData.size;
		this.suspension = new Suspension(
			definition.suspension,
			physicsData.suspensionRestLength,
			definition.wheels.adjustments.length,
		);
		this.tire = new Tire(definition.tire);
		const half = { x: chassisSize.x / 2, y: chassisSize.y / 2, z: chassisSize.z / 2 };
		const inertia = {
			x: (physicsData.mass / 3) * (half.y * half.y + half.z * half.z),
			y: (physicsData.mass / 3) * (half.x * half.x + half.z * half.z),
			z: (physicsData.mass / 3) * (half.x * half.x + half.y * half.y),
		};
		this.rollInertia = inertia.x;
		this.pitchInertia = inertia.z;
		this.wheelDynamics = new WheelDynamics(this.tire, physicsData.wheelRadius);
		for (let i = 0; i < definition.wheels.adjustments.length; i++) this.wheelSteps.push(createWheelStep());
		this.driveline = new Driveline(definition, this.wheelDynamics, this.wheelSteps);

		this.chassisBody = physicsWorld.createRigidBody({
			type: "dynamic",
			position: VehiclePhysics.START_POSITION,
			// as resistências são o arrasto e o rolamento
			linearDamping: 0,
			angularDamping: 0.01,
			canSleep: false,
			ccdEnabled: true,
		});

		// a massa inteira vai no primeiro sólido; os outros só dão forma
		physicsData.hulls.forEach((points, index) =>
			physicsWorld.createCollider(
				{
					shape: "convex",
					points,
					friction: 0.5,
					restitution: 0.1,
					...(index === 0
						? { massProperties: { mass: physicsData.mass, center: physicsData.centerOfMass, inertia } }
						: { density: 0 }),
					contactForceThreshold: CHASSIS_CONTACT_FORCE_THRESHOLD,
				},
				this.chassisBody,
			),
		);

		definition.wheels.adjustments.forEach((wheel, index) => {
			this.connectionPoints.push(new THREE.Vector3(wheel.position.x, wheel.position.y, wheel.position.z));
			this.hits.push(createRaycastHit());
			this.wheelSurface.push({ ...SURFACES.asphalt });
			this.wheelForward.push(new THREE.Vector3(1, 0, 0));
			this.wheelRight.push(new THREE.Vector3(0, 0, 1));
			this.wheelStates.push(createWheelState());
			this.tireHeat.push(new TireHeat(physicsData.wheelRadius, physicsData.treadWidth));
			const { heatCapacity, fadeTemperature } = definition.configs.brakeDiscs;
			this.brakeHeat.push(new BrakeHeat(index < 2 ? heatCapacity.front : heatCapacity.rear, fadeTemperature));
			this.driven.push(this.driveline.isDriven(index));
			this.steering.push(0);
			this.brakeTorques.push(0);
			this.wheels.push({
				previousSuspensionLength: this.suspension.wheels[index].restLength,
				previousSteering: 0,
				previousRotation: 0,
			});
			this.telemetry.wheels.push(createWheelTelemetry(this.suspension.wheels[index].restLength));
		});
	}

	/** Guarda os valores das rodas antes do passo (início do pré-passo) */
	savePreviousWheelStates(): void {
		for (let i = 0; i < this.wheels.length; i++) {
			const wheel = this.wheels[i];
			wheel.previousSuspensionLength = this.wheelSuspensionLength(i);
			wheel.previousSteering = this.wheelSteering(i);
			wheel.previousRotation = this.wheelRotation(i);
		}
	}

	/**
	 * Tira do freio pedido a força que os discos quentes não entregam. Chamar antes das assistências: o ABS conta com o
	 * torque que pede.
	 */
	fadeBrakes(commands: VehicleCommands): void {
		const torques = commands.wheelBrakeTorques;
		for (let i = 0; i < torques.length; i++) torques[i] *= this.brakeHeat[i].force;
	}

	/** Superaquece os discos, para teste: a pastilha passa a entregar no máximo esta parte da força (0,5–1) */
	heatBrakes(force: number): void {
		for (const disc of this.brakeHeat) disc.warmTo(force);
	}

	/**
	 * Guarda os comandos para as rodas (esterço nas dianteiras, freio de cada uma) e para
	 * o trem de força, e aplica o ar ao chassi
	 * @param dt passo de física (s): as forças do ar viram impulso por passo (N·s)
	 */
	applyCommands(commands: VehicleCommands, dt: number): void {
		for (let i = 0; i < this.steering.length; i++) {
			const { front, rear } = this.definition.alignment.current.toe;
			this.steering[i] = i < 2 ? commands.steeringAngle + sideOf(i) * front : sideOf(i) * rear;
			this.brakeTorques[i] = commands.wheelBrakeTorques[i];
		}
		this.telemetry.brake = commands.brake;
		const driveline = this.drivelineCommands;
		driveline.throttle = commands.throttle;
		driveline.torqueMultiplier = commands.torqueMultiplier;
		driveline.gearRatio = commands.gearRatio;
		driveline.clutchTorque = commands.clutchTorque;
		driveline.converterCoupling = commands.converterCoupling;
		this.applyAerodynamics(dt);
	}

	/** Arrasto no centro de massa, oposto à velocidade, e pressão vertical entre os eixos, contra o piso do chassi (N·s) */
	private applyAerodynamics(dt: number): void {
		const { aerodynamics } = this.definition;
		const chassis = this.chassisBody;
		const velocity = chassis.getLinearVelocity(this.tempVelocity);
		chassis.applyImpulse(aerodynamicDragImpulse(aerodynamics, velocity, dt, this.tempImpulse));
		if (aerodynamics.downforceArea === 0) return;

		const downforce = aerodynamicDownforce(aerodynamics, this.forwardSpeed());
		const rotation = chassis.getRotation(this.tempQuaternion);
		const front = this.connectionPoints[0].x;
		const rear = this.connectionPoints[2].x;
		const point = this.tempHardPoint
			.set(rear + (front - rear) * aerodynamics.downforceFront, 0, 0)
			.applyQuaternion(rotation)
			.add(chassis.getPosition(this.tempPosition));
		this.tempImpulse
			.copy(VehiclePhysics.LOCAL_DOWN)
			.applyQuaternion(rotation)
			.multiplyScalar(downforce * dt);
		chassis.applyImpulseAtPoint(this.tempImpulse, point);
	}

	/**
	 * Suspensão, pneus e depois os impulsos de todas as rodas; chamar no pré-passo, antes de `world.step()`.
	 * Todas as forças vêm do mesmo estado do chassi (nenhuma roda vê o impulso de outra), então o resultado não
	 * depende da ordem das rodas e um carro simétrico continua simétrico.
	 */
	updateVehicle(dt: number): void {
		this.crushBody();
		this.updateSuspension(dt);
		this.updateTires(dt);
		this.updateBrakeHeat(dt);
		this.applyWheelImpulses(dt);
	}

	/** A lataria que amassou no último passo tira giro do carro, no máximo todo ele */
	private crushBody(): void {
		const impulse = this.chassisBody.contactImpulse;
		if (impulse === 0) return;
		const spin = this.chassisBody.getAngularVelocity(this.tempAngularVelocity);
		const speed = spin.length();
		if (speed === 0) return;
		// inércia em torno do eixo do giro: rolar é mais fácil que girar de ponta
		const rotation = this.chassisBody.getRotation(this.tempQuaternion).invert();
		const axis = this.tempVector3.copy(spin).divideScalar(speed).applyQuaternion(rotation);
		const inertia = this.rollInertia * axis.x * axis.x + this.pitchInertia * (axis.y * axis.y + axis.z * axis.z);
		const lost = (impulse * BODY_CRUSH) / inertia;
		this.chassisBody.setAngularVelocity(spin.multiplyScalar(Math.max(0, 1 - lost / speed)));
	}

	/** O rolamento do pneu entra no torque de freio da roda, mas não esquenta o disco */
	private updateBrakeHeat(dt: number): void {
		const speed = Math.abs(this.forwardSpeed());
		const rolling = this.definition.configs.rollingResistanceTorque;
		for (let i = 0; i < this.brakeHeat.length; i++) {
			const torque = Math.max(0, this.brakeTorques[i] - rolling);
			const power = torque * Math.abs(this.wheelStates[i].angularVelocity);
			this.brakeHeat[i].step(power, speed, dt);
			this.telemetry.wheels[i].brakePower = power;
		}
	}

	/**
	 * Mede cada roda da fixação ao longo da suspensão e calcula as forças.
	 * Velocidade de compressão pela variação do comprimento no último passo (roda sem contato conta como estendida):
	 * a velocidade do corpo ao fim do passo não é a média do passo (subpassos do motor) e daria força de amortecimento
	 * em repouso. Logo após escrever o estado do chassi, vem da velocidade do corpo.
	 */
	private updateSuspension(dt: number): void {
		const chassis = this.chassisBody;
		const position = chassis.getPosition(this.tempPosition);
		const rotation = chassis.getRotation(this.tempQuaternion);
		const direction = this.tempDirection.copy(VehiclePhysics.LOCAL_DOWN).applyQuaternion(rotation);
		const radius = this.definition.physics.wheelRadius;

		for (let i = 0; i < this.connectionPoints.length; i++) {
			const hardPoint = this.tempHardPoint.copy(this.connectionPoints[i]).applyQuaternion(rotation).add(position);
			const hit = this.hits[i];
			const { restLength } = this.suspension.wheels[i];
			if (this.findContact(i, hardPoint, direction, restLength + radius, hit)) {
				const length = Math.min(restLength, Math.max(0, hit.distance - radius));
				const compressionRate = this.suspensionLengthsValid
					? (this.suspension.wheels[i].length - length) / dt
					: this.compressionRateFromVelocity(hardPoint, direction, hit);
				this.suspension.setContact(i, true, length, compressionRate);
			} else {
				this.suspension.setContact(i, false, restLength, 0);
			}
		}
		this.suspensionLengthsValid = true;

		this.suspension.computeForces();
	}

	/**
	 * Contato mais próximo da roda ao longo da suspensão: piso (SurfaceProbe) ou objeto (raio, ignorando o chassi).
	 * O material é o do piso; objetos valem como asfalto.
	 */
	private findContact(
		index: number,
		origin: Vec3Like,
		direction: Vec3Like,
		maxDistance: number,
		out: RaycastHit,
	): boolean {
		const surfaceHit = this.surfaceHit;
		const onSurface = surfaceContact(this.surface, origin, direction, maxDistance, this.surfaceSample, surfaceHit);
		const onCollider = this.physicsWorld.castRayWithNormal(origin, direction, maxDistance, out, this.chassisBody);
		const onObject = !onSurface || (onCollider && out.distance < surfaceHit.distance - SAME_SURFACE_TOLERANCE);
		copyMaterial(onObject ? SURFACES.asphalt : this.surfaceSample, this.wheelSurface[index]);
		if (!onSurface || (onCollider && out.distance <= surfaceHit.distance + SAME_SURFACE_TOLERANCE))
			return onCollider;
		out.distance = surfaceHit.distance;
		out.point.x = surfaceHit.point.x;
		out.point.y = surfaceHit.point.y;
		out.point.z = surfaceHit.point.z;
		out.normal.x = surfaceHit.normal.x;
		out.normal.y = surfaceHit.normal.y;
		out.normal.z = surfaceHit.normal.z;
		out.body = null;
		return true;
	}

	/**
	 * Impulsos (N·s) de cada roda em contato: suspensão ao longo da normal no ponto de fixação, pneu nos eixos da roda
	 * no ponto de contato
	 */
	private applyWheelImpulses(dt: number): void {
		const chassis = this.chassisBody;
		const position = chassis.getPosition(this.tempPosition);
		const rotation = chassis.getRotation(this.tempQuaternion);
		for (let i = 0; i < this.connectionPoints.length; i++) {
			const wheel = this.suspension.wheels[i];
			if (!wheel.inContact) continue;
			const hit = this.hits[i];
			const normal = hit.normal;
			const impulse = wheel.force * dt;
			this.tempImpulse.set(normal.x * impulse, normal.y * impulse, normal.z * impulse);
			const hardPoint = this.tempHardPoint.copy(this.connectionPoints[i]).applyQuaternion(rotation).add(position);
			chassis.applyImpulseAtPoint(this.tempImpulse, hardPoint);

			const state = this.wheelStates[i];
			this.tempImpulse
				.copy(this.wheelForward[i])
				.multiplyScalar(state.longitudinalForce * dt)
				.addScaledVector(this.wheelRight[i], state.lateralForce * dt);
			chassis.applyImpulseAtPoint(this.tempImpulse, hit.point);
		}
	}

	/**
	 * Velocidade de compressão (m/s) pela velocidade relativa ao longo da normal / cos(normal, suspensão):
	 * deslizar sobre o chão não comprime; com a suspensão quase paralela ao chão (cos > −0,1) é zero
	 */
	private compressionRateFromVelocity(hardPoint: THREE.Vector3, direction: THREE.Vector3, hit: RaycastHit): number {
		const velocity = this.chassisBody.getVelocityAtPoint(hardPoint, this.tempPointVelocity);
		if (hit.body) velocity.sub(hit.body.getVelocityAtPoint(hit.point, this.tempGroundVelocity));
		const normal = hit.normal;
		const normalDotDirection = normal.x * direction.x + normal.y * direction.y + normal.z * direction.z;
		const normalSpeed = normal.x * velocity.x + normal.y * velocity.y + normal.z * velocity.z;
		return normalDotDirection < -0.1 ? normalSpeed / normalDotDirection : 0;
	}

	/**
	 * Pneus: velocidade do contato nos eixos da roda (frente esterçada e direita, projetadas no plano de contato),
	 * carga da suspensão deste passo e freio → WheelDynamics.prepare; as rodas livres são resolvidas sem torque e as
	 * motrizes pelo trem de força (Driveline); forças aplicadas depois.
	 * A massa do contato é a fração, pela carga da roda, da massa efetiva do chassi para um impulso horizontal no
	 * chão: 1 / (1/m + h²/I), com h a altura do centro de massa sobre o contato e I a inércia de rolagem (lateral)
	 * ou de arfagem (longitudinal). Sem isso o pneu, que em baixa velocidade zera o escorregamento no passo,
	 * passaria do ponto (o impulso no chão também gira o chassi). Roda sem contato só gira.
	 */
	private updateTires(dt: number): void {
		const chassis = this.chassisBody;
		const rotation = chassis.getRotation(this.tempQuaternion);
		const mass = this.definition.physics.mass;
		const centerOfMass = this.tempVector3
			.copy(this.definition.physics.centerOfMass)
			.applyQuaternion(rotation)
			.add(chassis.getPosition(this.tempPosition));
		const up = this.tempDirection.set(0, 1, 0).applyQuaternion(rotation);
		const wheelInertia = this.definition.physics.wheelInertia;
		const { axleGrip, looseGrip } = this.definition.tire;
		const { alignment } = this.definition;
		this.tempRight.copy(VehiclePhysics.LOCAL_RIGHT).applyQuaternion(rotation);
		const input = this.stepInput;

		const position = chassis.getPosition(this.tempPosition);
		// a gravidade age em subpassos do motor: na rampa o carro anda durante o passo e termina parado
		const drift = this.tempDrift.set(0, 0, 0);
		if (this.hasPreviousPosition)
			drift
				.subVectors(position, this.previousPosition)
				.divideScalar(dt)
				.sub(chassis.getLinearVelocity(this.tempVelocity));
		this.previousPosition.copy(position);
		this.hasPreviousPosition = true;

		let totalLoad = 0;
		for (let i = 0; i < this.suspension.wheels.length; i++) totalLoad += this.suspension.wheels[i].force;

		for (let i = 0; i < this.wheelStates.length; i++) {
			const suspension = this.suspension.wheels[i];
			const load = suspension.inContact ? suspension.force : 0;
			input.driveTorque = 0;
			input.brakeTorque = this.brakeTorques[i] + this.surfaceDragTorque(i);
			input.inertia = wheelInertia;
			const surface = this.wheelSurface[i];
			input.grip =
				surface.grip * (1 - surface.looseness * (1 - looseGrip)) * (i < 2 ? axleGrip.front : axleGrip.rear);
			input.normalLoad = load;
			input.longitudinalContactMass = 0;
			input.lateralContactMass = 0;
			input.longitudinalSpeed = 0;
			input.lateralSpeed = 0;
			input.longitudinalDrift = 0;
			input.lateralDrift = 0;

			if (load <= 0) {
				this.prepareWheel(i, input, dt);
				continue;
			}

			const hit = this.hits[i];
			const height =
				(centerOfMass.x - hit.point.x) * up.x +
				(centerOfMass.y - hit.point.y) * up.y +
				(centerOfMass.z - hit.point.z) * up.z;
			const share = load / totalLoad;
			input.longitudinalContactMass = share / (1 / mass + (height * height) / this.pitchInertia);
			input.lateralContactMass = share / (1 / mass + (height * height) / this.rollInertia);
			const normal = this.tempNormal.set(hit.normal.x, hit.normal.y, hit.normal.z);
			const steer = this.steering[i];
			// seno do ângulo entre o eixo lateral do chassi e o piso: em poucos graus, a própria inclinação (rad)
			const lean = -this.tempRight.dot(normal);
			input.grip *= alignmentGrip(
				alignment,
				i < 2,
				sideOf(i),
				lean,
				this.wheelStates[i].lateralForce / load,
				i < 2 ? steer : 0,
			);
			const forward = this.wheelForward[i].set(cos(steer), 0, -sin(steer)).applyQuaternion(rotation);
			forward.addScaledVector(normal, -forward.dot(normal)).normalize();
			const right = this.wheelRight[i].crossVectors(forward, normal);

			const velocity = chassis.getVelocityAtPoint(hit.point, this.tempPointVelocity);
			if (hit.body) velocity.sub(hit.body.getVelocityAtPoint(hit.point, this.tempGroundVelocity));
			input.longitudinalSpeed = velocity.dot(forward);
			input.lateralSpeed = velocity.dot(right);
			input.longitudinalDrift = drift.dot(forward);
			input.lateralDrift = drift.dot(right);

			this.prepareWheel(i, input, dt);
		}

		this.driveline.step(this.drivelineCommands, dt);
		for (let i = 0; i < this.wheelStates.length; i++)
			this.wheelDynamics.commit(this.wheelStates[i], this.wheelSteps[i]);
	}

	/** Torque com que o piso segura a roda, além do rolamento no asfalto (N·m) */
	private surfaceDragTorque(index: number): number {
		const wheel = this.suspension.wheels[index];
		return wheel.inContact
			? this.wheelSurface[index].rollingCoefficient * wheel.force * this.definition.physics.wheelRadius
			: 0;
	}

	private prepareWheel(index: number, input: Readonly<WheelStepInput>, dt: number): void {
		const step = this.wheelSteps[index];
		this.wheelDynamics.prepare(this.wheelStates[index], input, dt, step);
		if (!this.driven[index]) this.wheelDynamics.solve(step, 0, false);
	}

	/**
	 * Atualiza a telemetria com o resultado do último passo; chamar no início do pré-passo
	 * @param dt passo de física (s)
	 * @param state estado do veículo no último passo (rotação e marcha)
	 */
	updateTelemetry(dt: number, state: Readonly<VehicleState>): void {
		const telemetry = this.telemetry;
		const driveline = this.driveline;
		telemetry.engineRpm = driveline.engineRpm();
		telemetry.gear = state.gear;
		telemetry.clutchSlipRpm =
			(driveline.engineSpeed - this.drivelineCommands.gearRatio * driveline.outputSpeed(this.wheelStates)) *
			RAD_PER_SECOND_TO_RPM;
		telemetry.clutchLocked = driveline.clutchLocked;
		const throttle = this.drivelineCommands.throttle;
		telemetry.engineLoad = driveline.engine.effectiveThrottle(telemetry.engineRpm, throttle);
		telemetry.engineTorque = driveline.engine.torque(
			driveline.engineSpeed,
			throttle,
			this.drivelineCommands.torqueMultiplier,
		);
		telemetry.revLimiterActive = throttle > 0 && driveline.engine.revLimiterCut(telemetry.engineRpm) > 0;
		const velocity = this.chassisBody.getLinearVelocity(this.tempVelocity);
		this.chassisBody.getRotation(this.tempQuaternion);
		const forward = this.tempVector3.copy(VehiclePhysics.LOCAL_FORWARD).applyQuaternion(this.tempQuaternion);
		const right = this.tempRight.copy(VehiclePhysics.LOCAL_RIGHT).applyQuaternion(this.tempQuaternion);

		telemetry.timeStep = dt;
		telemetry.speed = velocity.length();
		telemetry.forwardSpeed = velocity.dot(forward);
		telemetry.lateralSpeed = velocity.dot(right);
		const angular = this.chassisBody.getAngularVelocity(this.tempAngularVelocity);
		const up = this.tempDirection.copy(VehiclePhysics.LOCAL_DOWN).applyQuaternion(this.tempQuaternion);
		telemetry.yawRate = -angular.dot(up);

		if (this.hasPreviousVelocity && dt > 0) {
			const previous = this.previousVelocity;
			const ax = (velocity.x - previous.x) / dt;
			const ay = (velocity.y - previous.y) / dt;
			const az = (velocity.z - previous.z) / dt;
			telemetry.longitudinalAccelerationG = (ax * forward.x + ay * forward.y + az * forward.z) / STANDARD_GRAVITY;
			telemetry.lateralAccelerationG = (ax * right.x + ay * right.y + az * right.z) / STANDARD_GRAVITY;
		} else {
			telemetry.longitudinalAccelerationG = 0;
			telemetry.lateralAccelerationG = 0;
		}
		this.previousVelocity.copy(velocity);
		this.hasPreviousVelocity = true;

		// a média das duas: a convergência, oposta em cada uma, não é volante virado
		telemetry.steeringAngle = 0.5 * (this.wheelSteering(0) + this.wheelSteering(1));
		for (let i = 0; i < telemetry.wheels.length; i++) {
			const wheel = telemetry.wheels[i];
			const suspension = this.suspension.wheels[i];
			const tire = this.wheelStates[i];
			wheel.inContact = suspension.inContact;
			wheel.suspensionLength = suspension.length;
			wheel.compression = suspension.compression;
			wheel.suspensionForce = suspension.force;
			wheel.forwardImpulse = tire.longitudinalForce * dt;
			wheel.sideImpulse = tire.lateralForce * dt;
			wheel.steering = this.wheelSteering(i);
			wheel.angularVelocity = tire.angularVelocity;
			wheel.slipRatio = tire.slipRatio;
			wheel.slipAngle = tire.slipAngle;
			wheel.longitudinalForce = tire.longitudinalForce;
			wheel.lateralForce = tire.lateralForce;
			wheel.surfaceDragTorque = this.surfaceDragTorque(i);
			wheel.surfaceRoughness = suspension.inContact ? this.wheelSurface[i].roughness : 0;
			wheel.surfaceLooseness = suspension.inContact ? this.wheelSurface[i].looseness : 0;
			wheel.driveTorque = this.driven[i] ? this.wheelSteps[i].driveTorque : 0;
			wheel.normalizedSlip = hypot(
				tire.slipRatio / this.tire.peakSlipRatio,
				tire.slipAngle / this.tire.peakSlipAngle,
			);

			const heat = this.tireHeat[i];
			const radius = this.definition.physics.wheelRadius;
			// em piso solto o trabalho revolve o chão em vez de queimar a borracha
			const friction =
				(1 - wheel.surfaceLooseness) *
				hypot(tire.longitudinalForce, tire.lateralForce) *
				tireSlideSpeed(telemetry, i, radius);
			if (dt > 0) heat.step(friction, Math.abs(tire.angularVelocity) * radius, telemetry.speed, dt);
			wheel.surfaceTemperature = heat.surface;
			wheel.brakeTemperature = this.brakeHeat[i].temperature;
			wheel.brakeEfficiency = this.brakeHeat[i].force;
			wheel.vaporPower = heat.vaporPower;
		}
	}

	/** Velocidade do chassi ao longo de +X local (m/s; negativa em ré) */
	forwardSpeed(): number {
		const velocity = this.chassisBody.getLinearVelocity(this.tempVelocity);
		this.chassisBody.getRotation(this.tempQuaternion);
		const forward = this.tempVector3.copy(VehiclePhysics.LOCAL_FORWARD).applyQuaternion(this.tempQuaternion);
		return velocity.x * forward.x + velocity.y * forward.y + velocity.z * forward.z;
	}

	/**
	 * Direção em que o eixo dianteiro anda em relação à frente do chassi (rad; positiva à esquerda, como o esterço):
	 * com o volante neste ângulo as rodas dianteiras não derivam. Zero de ré.
	 */
	frontTravelAngle(): number {
		return this.axleTravelAngle(0);
	}

	/** O mesmo, do eixo traseiro: como ele não esterça, é a deriva das rodas traseiras */
	rearTravelAngle(): number {
		return this.axleTravelAngle(2);
	}

	/** @param left índice da roda esquerda do eixo; a direita é a seguinte */
	private axleTravelAngle(left: number): number {
		const rotation = this.chassisBody.getRotation(this.tempQuaternion);
		const point = this.tempHardPoint
			.addVectors(this.connectionPoints[left], this.connectionPoints[left + 1])
			.multiplyScalar(0.5)
			.applyQuaternion(rotation)
			.add(this.chassisBody.getPosition(this.tempPosition));
		const velocity = this.chassisBody.getVelocityAtPoint(point, this.tempPointVelocity);
		const forward = velocity.dot(this.tempVector3.copy(VehiclePhysics.LOCAL_FORWARD).applyQuaternion(rotation));
		if (forward <= 0) return 0;
		return atan2(-velocity.dot(this.tempRight.copy(VehiclePhysics.LOCAL_RIGHT).applyQuaternion(rotation)), forward);
	}

	/**
	 * Velocidade da saída do câmbio em unidades de banda de rodagem ω·r (m/s; negativa em ré): média das rodas
	 * motrizes pela cinemática dos diferenciais (no central, ponderada pela repartição de torque)
	 */
	drivenWheelSpeed(): number {
		return this.driveline.outputSpeed(this.wheelStates) * this.definition.physics.wheelRadius;
	}

	/** Rotação do motor (rpm) */
	engineRpm(): number {
		return this.driveline.engineRpm();
	}

	/** Comprimento atual da suspensão (m) */
	wheelSuspensionLength(index: number): number {
		return this.suspension.wheels[index].length;
	}

	/** Esterço atual (rad) */
	wheelSteering(index: number): number {
		return this.steering[index] ?? 0;
	}

	/** Giro acumulado (rad) */
	wheelRotation(index: number): number {
		return this.wheelStates[index]?.rotation ?? 0;
	}

	wheelIsInContact(index: number): boolean {
		return this.suspension.wheels[index]?.inContact ?? false;
	}

	/** Frente do chassi, em eixos do mundo; o vetor é reaproveitado */
	forwardDirection(): THREE.Vector3 {
		return this.tempVector3
			.copy(VehiclePhysics.LOCAL_FORWARD)
			.applyQuaternion(this.chassisBody.getRotation(this.tempQuaternion));
	}

	/**
	 * Põe o carro parado sobre o piso, nivelado com ele, pouco acima da altura de repouso.
	 * @param position ponto do mundo (m); vale o piso mais alto até 1 m acima dele
	 * @param direction frente do carro no plano (qualquer comprimento)
	 * @returns false, sem mexer no carro, se não há piso ali
	 */
	placeOnSurface(position: Readonly<Vec3Like>, direction: Readonly<{ x: number; z: number }>): boolean {
		const ground = createSurfaceSample();
		if (!this.surface.sample(position.x, position.z, position.y + 1, ground)) return false;
		const up = new THREE.Vector3().copy(ground.normal);
		const forward = new THREE.Vector3(direction.x, 0, direction.z);
		if (forward.lengthSq() < 1e-6) forward.copy(VehiclePhysics.LOCAL_FORWARD);
		forward.addScaledVector(up, -forward.dot(up)).normalize();
		const right = new THREE.Vector3().crossVectors(forward, up);
		// suspensão esticada, com as rodas encostando no piso
		const { wheels } = this.suspension;
		const reach = Math.max(wheels[0].restLength, wheels[2].restLength);
		const height = reach + this.definition.physics.wheelRadius - this.connectionPoints[0].y;
		this.restoreChassisState({
			position: new THREE.Vector3(position.x, ground.height, position.z).addScaledVector(up, height),
			rotation: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(forward, up, right)),
			linearVelocity: { x: 0, y: 0, z: 0 },
			angularVelocity: { x: 0, y: 0, z: 0 },
		});
		return true;
	}

	/** Velocidade angular de cada roda = velocidade do chassi no ponto de fixação, ao longo da frente, / raio */
	private syncWheelSpeeds(): void {
		const chassis = this.chassisBody;
		const position = chassis.getPosition(this.tempPosition);
		const rotation = chassis.getRotation(this.tempQuaternion);
		const forward = this.tempVector3.copy(VehiclePhysics.LOCAL_FORWARD).applyQuaternion(rotation);
		const radius = this.definition.physics.wheelRadius;
		for (let i = 0; i < this.wheelStates.length; i++) {
			const hardPoint = this.tempHardPoint.copy(this.connectionPoints[i]).applyQuaternion(rotation).add(position);
			const velocity = chassis.getVelocityAtPoint(hardPoint, this.tempPointVelocity);
			this.wheelStates[i].angularVelocity = velocity.dot(forward) / radius;
		}
	}

	/**
	 * Teleporta o chassi para o estado dado, sem interpolar a partir da pose anterior. As rodas passam a rolar sem
	 * escorregar na velocidade do chassi no ponto de fixação, e o motor gira na rotação da marcha do último comando.
	 */
	restoreChassisState(state: Readonly<ChassisState>): void {
		this.chassisBody.setPosition(state.position);
		this.chassisBody.setRotation(state.rotation);
		this.chassisBody.setLinearVelocity(state.linearVelocity);
		this.chassisBody.setAngularVelocity(state.angularVelocity);
		this.suspensionLengthsValid = false;
		for (const wheel of this.wheelStates) wheel.longitudinalHold = wheel.lateralHold = 0;
		this.syncWheelSpeeds();
		this.driveline.synchronize(this.wheelStates, this.drivelineCommands.gearRatio);
		this.physicsWorld.resetInterpolation(this.chassisBody);
		this.hasPreviousVelocity = this.hasPreviousPosition = false;
	}

	/** Remove o chassi (corpo e colisor) do mundo */
	destroy(): void {
		this.physicsWorld.removeRigidBody(this.chassisBody);
	}
}
