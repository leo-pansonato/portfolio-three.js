import * as THREE from "three";
import GarageCamera from "../camera/GarageCamera";
import InspectionCamera, { createInspectionShots } from "../camera/InspectionCamera";
import ChaseCamera, { CameraRaycast, ChaseFraming, GroundHeight } from "../camera/ChaseCamera";
import { wrapAngle } from "../camera/criticalSpring";
import { Viewpoint } from "../camera/viewpoint";
import { CameraConfig, CameraMode } from "../data/vehicles";
import { LookInput } from "../input/InputFrame";
import { createRaycastHit, PhysicsWorld } from "../physics/PhysicsWorld";
import { createSurfaceSample, SurfaceProbe } from "../world/SurfaceProbe";
import GameComponent from "./GameComponent";
import Player from "./Player";

/**
 * Câmera do jogador: perseguição em 3ª pessoa (ChaseCamera) e câmeras presas ao chassi (capô e 1ª pessoa).
 * Olhar livre pelo mouse (ponteiro travado) e pelo analógico direito; nas câmeras presas, auto-centro ao soltar.
 * Zoom pela roda em todos os modos (distância na perseguição, FOV nas presas), guardado por modo; `resetCamera` volta ao padrão.
 * Sem `physicsWorld`, a perseguição usa a pose do fim do passo e não colide com o cenário.
 */
export default class CameraController extends GameComponent {
	private readonly camera: THREE.PerspectiveCamera;
	private readonly target: Player;
	private readonly look: Readonly<LookInput>;
	private readonly physicsWorld: PhysicsWorld | null;

	private currentMode: CameraMode = CameraMode.THIRD_PERSON;
	private readonly availableModes: CameraMode[] = [CameraMode.THIRD_PERSON, CameraMode.HOOD, CameraMode.FIRST_PERSON];

	/** Olhar do jogador relativo ao veículo (rad): + direita, + cima */
	private lookYaw = 0;
	private lookPitch = 0;

	/** Fator do jogador sobre o olhar livre */
	sensitivity = 1;
	/** Mouse para a frente olha para baixo */
	invertY = false;
	/** O campo de visão abre com a velocidade */
	dynamicFov = true;
	/** Menos movimento: a câmera da garagem corta em vez de deslizar */
	reducedMotion = false;
	/** Força do tremor em piso áspero e alta velocidade (0–1) */
	shake = 0;
	/** Nas câmeras presas, o horizonte não inclina nem mergulha com a carroceria */
	stableHorizon = false;

	private readonly FOV_SPEEDS = [80 / 3.6, 250 / 3.6] as const; // m/s em que o campo de visão começa e termina de abrir
	private readonly FOV_GAIN = 10; // graus
	private readonly FOV_TIME = 0.6; // s
	private readonly SHAKE_SPEEDS = [40 / 3.6, 160 / 3.6] as const; // m/s em que o tremor começa e chega ao máximo
	private readonly SHAKE_ANGLE = 0.008; // rad, com a opção em 100%
	private readonly HORIZON_TIME = 0.5; // s
	private readonly MOUSE_SENSITIVITY = 0.002; // rad/px
	private readonly AUTO_CENTER_DELAY = 0.6; // s
	private readonly AUTO_CENTER_RATE = 3.0; // 1/s
	private readonly RIGID_MAX_YAW = 2.0; // rad
	private readonly RIGID_MAX_PITCH = 1.0;
	private readonly CHASE_MIN_ELEVATION = -0.2;
	private readonly CHASE_MAX_ELEVATION = 1.2;
	private readonly ZOOM_STEP = 1.1; // fator por entalhe da roda
	private readonly ZOOM_RATE = 12; // 1/s, suavização do zoom
	/** Fator de zoom por modo: escala da distância na perseguição, do FOV nas presas */
	private readonly ZOOM_LIMITS: Record<CameraMode, readonly [number, number]> = {
		[CameraMode.THIRD_PERSON]: [0.6, 2.5],
		[CameraMode.HOOD]: [0.5, 1.3],
		[CameraMode.FIRST_PERSON]: [0.5, 1.3],
	};
	private readonly zoomTarget: Record<CameraMode, number> = {
		[CameraMode.THIRD_PERSON]: 1,
		[CameraMode.HOOD]: 1,
		[CameraMode.FIRST_PERSON]: 1,
	};
	private zoom = 1;

	private inspection: InspectionCamera | null = null;
	private garageCamera: GarageCamera | null = null;
	private readonly chase = new ChaseCamera();
	private readonly chaseTarget = {
		position: new THREE.Vector3(),
		quaternion: new THREE.Quaternion(),
		velocity: new THREE.Vector3(),
		angularVelocity: new THREE.Vector3(),
	};
	private readonly framing: ChaseFraming = { distance: 0, height: 0, lookAtHeight: 0, fov: 60 };
	private readonly raycast: CameraRaycast | undefined;
	private readonly hit = createRaycastHit();
	private readonly groundHeight: GroundHeight;
	private readonly groundSample = createSurfaceSample();

	/** Quanto o campo de visão está aberto pela velocidade (graus) */
	private speedFov = 0;
	/** Tremor atual (0–1) e a fase dele (s) */
	private tremor = 0;
	private tremorTime = 0;
	/** Inclinação da subida ou descida seguida com o horizonte estável (rad) */
	private stablePitch = 0;
	private readonly _view = new THREE.Quaternion();
	private readonly _euler = new THREE.Euler(0, 0, 0, "YXZ");

	private readonly _lookAtPos = new THREE.Vector3();
	private readonly _offset = new THREE.Vector3();
	private readonly _up = new THREE.Vector3();
	private readonly _lookEuler = new THREE.Euler(0, 0, 0, "YXZ");

	constructor(
		camera: THREE.PerspectiveCamera,
		target: Player,
		look: Readonly<LookInput>,
		surface: SurfaceProbe,
		physicsWorld: PhysicsWorld | null = null,
	) {
		super();
		this.camera = camera;
		this.target = target;
		this.look = look;
		this.physicsWorld = physicsWorld;
		this.groundHeight = (x, z, maxY) =>
			surface.sample(x, z, maxY, this.groundSample) ? this.groundSample.height : null;

		if (physicsWorld) {
			this.raycast = (origin, direction, maxDistance) =>
				physicsWorld.castRayWithNormal(
					origin,
					direction,
					maxDistance,
					this.hit,
					this.target.physics.chassisBody,
				)
					? this.hit.distance
					: null;
		}
	}

	get mode(): CameraMode {
		return this.currentMode;
	}

	/** De onde a imagem é vista; o passeio da abertura conta como de fora */
	get viewpoint(): Viewpoint {
		const inGarage = this.garageCamera !== null && !this.garageCamera.handedOver;
		if (this.isInspecting || inGarage || this.currentMode === CameraMode.THIRD_PERSON) return "outside";
		return this.currentMode === CameraMode.HOOD ? "hood" : "cabin";
	}

	/** Luz da imagem (0–1): as câmeras de inspeção e da garagem escurecem nos cortes */
	get fade(): number {
		return this.inspection?.fade ?? this.garageCamera?.fade ?? 1;
	}

	get isInspecting(): boolean {
		return this.inspection !== null && !this.inspection.leaving;
	}

	/** Passeia pelos detalhes do veículo até `stopInspection`; `onShot` recebe o nome de cada tomada */
	startInspection(onShot?: (name: string) => void): void {
		const { physics, wheels, cameraSettings, body } = this.target.getDefinition();
		const wheel = wheels.adjustments[1].position;
		const { offset } = cameraSettings[CameraMode.FIRST_PERSON];
		const shots = createInspectionShots({
			halfLength: physics.size.x / 2,
			wheel: [wheel.x, wheel.y - physics.suspensionRestLength, wheel.z],
			// os olhos são dados nos eixos do modelo (frente em +Z, esquerda em +X)
			driver: [offset!.z + body.position.x, offset!.y + body.position.y, -offset!.x],
			tailLight: [body.tailLight.x, body.tailLight.y, body.tailLight.z],
		});
		// quem esperava um corte do passeio anterior não pode ficar esperando
		this.inspection?.leave();
		this.inspection = new InspectionCamera(shots, onShot);
	}

	/** Resolve `true` numa hora boa para revelar o carro na tomada em cena, `false` se o passeio acabou */
	inspectionRevealTime(): Promise<boolean> {
		return this.inspection?.revealTime() ?? Promise.resolve(false);
	}

	/** Volta à câmera do jogo com uma transição; na garagem, com um corte: o caminho passaria pelos outros carros */
	stopInspection(): void {
		this.inspection?.leave();
		if (!this.garageCamera || !this.inspection) return;
		this.inspection = null;
		this.garageCamera.cut();
	}

	/** A câmera da garagem, enquanto é ela que se vê */
	get garage(): GarageCamera | null {
		return this.garageCamera;
	}

	/** Passa à câmera da garagem, diante da vaga com centro em `bay` (m, no eixo Z) */
	enterGarage(bay: number): void {
		this.exitGarage();
		this.garageCamera = new GarageCamera(bay, this.reducedMotion);
	}

	/** Contorna o carro até a câmera do jogo; para dentro dele, só com um corte */
	leaveGarage(): void {
		this.garageCamera?.leave(this.currentMode !== CameraMode.THIRD_PERSON);
	}

	/** Larga a câmera da garagem onde estiver */
	exitGarage(): void {
		this.stopInspection();
		this.garageCamera = null;
	}

	cycleCameraMode() {
		if (this.isInspecting) {
			this.stopInspection();
			return;
		}
		const currentIndex = this.availableModes.indexOf(this.currentMode);
		this.setMode(this.availableModes[(currentIndex + 1) % this.availableModes.length]);
	}

	setMode(mode: CameraMode): void {
		if (mode === this.currentMode) return;
		this.currentMode = mode;

		this.lookYaw = 0;
		this.lookPitch = 0;
		this.zoom = this.zoomTarget[this.currentMode];
		this.chase.reset();
		this.camera.up.set(0, 1, 0);
	}

	/** Alinha ao carro sem transição, depois de um teleporte */
	snap(): void {
		this.chase.reset();
	}

	/** Volta a câmera ativa ao enquadramento padrão: olhar ao centro e sem zoom */
	resetCamera(): void {
		this.lookYaw = 0;
		this.lookPitch = 0;
		this.zoomTarget[this.currentMode] = 1;
		this.zoom = 1;
		this.chase.reset();
	}

	update(deltaTime: number): void {
		const config = this.target.getCameraConfig()[this.currentMode];
		const rigid = this.currentMode !== CameraMode.THIRD_PERSON;

		this.updateLook(deltaTime, rigid);
		this.updateZoom(deltaTime);
		this.updateSpeedFov(deltaTime);

		if (rigid) {
			this.updateRigidCamera(deltaTime, config);
			this.camera.fov = (config.fov || 75) * this.zoom + this.speedFov;
		} else {
			this.updateChaseCamera(deltaTime, config);
		}
		this.applyShake(deltaTime);
		if (this.garageCamera) {
			this.garageCamera.update(deltaTime, this.camera, this.target.chassisPose);
			if (this.garageCamera.finished) this.garageCamera = null;
		}
		if (this.inspection) {
			this.inspection.update(deltaTime, this.camera, this.target.chassisPose, this.target.isModelComplete);
			if (this.inspection.finished) this.inspection = null;
		}

		this.camera.updateProjectionMatrix();
	}

	/** Mouse (px → rad) e analógico (rad/s → rad), limites por modo e auto-centro */
	private updateLook(deltaTime: number, rigid: boolean): void {
		const look = this.look;
		const pitchGain = this.invertY ? -this.sensitivity : this.sensitivity;
		if (look.dragging) {
			this.lookYaw += look.deltaX * this.MOUSE_SENSITIVITY * this.sensitivity;
			this.lookPitch -= look.deltaY * this.MOUSE_SENSITIVITY * pitchGain;
		}
		this.lookYaw += look.yawRate * this.sensitivity * deltaTime;
		this.lookPitch += look.pitchRate * pitchGain * deltaTime;

		if (rigid) {
			this.lookYaw = THREE.MathUtils.clamp(this.lookYaw, -this.RIGID_MAX_YAW, this.RIGID_MAX_YAW);
			this.lookPitch = THREE.MathUtils.clamp(this.lookPitch, -this.RIGID_MAX_PITCH, this.RIGID_MAX_PITCH);
		} else {
			this.lookYaw = wrapAngle(this.lookYaw);
			this.lookPitch = THREE.MathUtils.clamp(
				this.lookPitch,
				-this.CHASE_MAX_ELEVATION,
				-this.CHASE_MIN_ELEVATION,
			);
		}

		if ((rigid || look.returning) && look.secondsSinceMove > this.AUTO_CENTER_DELAY) {
			const keep = Math.exp(-this.AUTO_CENTER_RATE * deltaTime);
			this.lookYaw *= keep;
			this.lookPitch *= keep;
		}
	}

	/** Roda do mouse: fator exponencial por entalhe, limitado por modo e suavizado (independente do FPS) */
	private updateZoom(deltaTime: number): void {
		const mode = this.currentMode;
		const [min, max] = this.ZOOM_LIMITS[mode];
		if (this.look.zoomSteps !== 0) {
			const target = this.zoomTarget[mode] * Math.pow(this.ZOOM_STEP, this.look.zoomSteps);
			this.zoomTarget[mode] = THREE.MathUtils.clamp(target, min, max);
		}
		this.zoom += (this.zoomTarget[mode] - this.zoom) * (1 - Math.exp(-this.ZOOM_RATE * deltaTime));
	}

	private updateSpeedFov(deltaTime: number): void {
		const speed = Math.abs(this.target.getTelemetry().forwardSpeed);
		const open = this.dynamicFov
			? THREE.MathUtils.clamp(THREE.MathUtils.inverseLerp(...this.FOV_SPEEDS, speed), 0, 1)
			: 0;
		this.speedFov += (open * this.FOV_GAIN - this.speedFov) * (1 - Math.exp(-deltaTime / this.FOV_TIME));
	}

	/** Tremor pequeno, só de rotação, pela aspereza média do piso sob as rodas */
	private applyShake(deltaTime: number): void {
		const { forwardSpeed, wheels } = this.target.getTelemetry();
		let roughness = 0;
		for (let i = 0; i < wheels.length; i++) roughness += wheels[i].surfaceRoughness / wheels.length;
		const strength =
			this.shake * roughness * THREE.MathUtils.smoothstep(Math.abs(forwardSpeed), ...this.SHAKE_SPEEDS);
		this.tremor += (strength - this.tremor) * (1 - Math.exp(-deltaTime / 0.1));
		if (this.tremor < 1e-3) return;
		this.tremorTime += deltaTime;
		const t = this.tremorTime;
		const angle = this.tremor * this.SHAKE_ANGLE;
		// frequências sem múltiplo comum: não se percebe repetição
		this.camera.rotateX(angle * (0.6 * Math.sin(83 * t) + 0.4 * Math.sin(131 * t + 1)));
		this.camera.rotateZ(angle * (0.6 * Math.sin(71 * t + 2) + 0.4 * Math.sin(109 * t)));
	}

	/** Perseguição: pivô no mesh (pose interpolada), rumo e velocidades do chassi */
	private updateChaseCamera(deltaTime: number, config: CameraConfig): void {
		const target = this.chaseTarget;
		const body = this.target.physics.chassisBody;
		target.position.copy(this.target.getPosition());
		if (!this.physicsWorld?.getInterpolatedPose(body, this._offset, target.quaternion)) {
			body.getRotation(target.quaternion);
		}
		body.getLinearVelocity(target.velocity);
		body.getAngularVelocity(target.angularVelocity);

		const framing = this.framing;
		framing.distance = config.distance * this.zoom;
		framing.height = config.height * this.zoom;
		framing.lookAtHeight = config.lookAtOffset.y;
		framing.fov = (config.fov || 60) + this.speedFov;

		this.chase.update(deltaTime, target, framing, this.lookYaw, -this.lookPitch, this.raycast, this.groundHeight);

		this.camera.up.set(0, 1, 0);
		this.camera.position.copy(this.chase.position);
		this.camera.lookAt(this.chase.lookAt);
		this.camera.fov = this.chase.fov;
	}

	/** Capô e 1ª pessoa: offset e olhar no referencial do mesh do veículo (frente em +Z do modelo) */
	private updateRigidCamera(deltaTime: number, config: CameraConfig): void {
		const carQuaternion = this.target.getQuaternion();
		if (!carQuaternion) return;
		const carPosition = this.target.getPosition();

		const view = this._view.copy(carQuaternion);
		if (this.stableHorizon) {
			const euler = this._euler.setFromQuaternion(carQuaternion);
			this.stablePitch += (euler.x - this.stablePitch) * (1 - Math.exp(-deltaTime / this.HORIZON_TIME));
			view.setFromEuler(euler.set(this.stablePitch, euler.y, 0));
		}
		this.camera.up.copy(this._up.set(0, 1, 0).applyQuaternion(view));

		this._offset.set(config.offset?.x ?? 0.175, config.offset?.y ?? 0.53, config.offset?.z ?? -0.2);
		this._offset.applyQuaternion(carQuaternion);
		this.camera.position.copy(carPosition).add(this._offset);

		this._lookEuler.set(-this.lookPitch, -this.lookYaw, 0);
		this._lookAtPos.set(0, 0, 20).applyEuler(this._lookEuler).applyQuaternion(view);
		this._lookAtPos.add(this.camera.position);
		this.camera.lookAt(this._lookAtPos);
	}
}
