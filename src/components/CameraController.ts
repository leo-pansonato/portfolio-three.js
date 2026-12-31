import * as THREE from "three";
import InspectionCamera, { createInspectionShots } from "../camera/InspectionCamera";
import ChaseCamera, { CameraRaycast, ChaseFraming } from "../camera/ChaseCamera";
import { wrapAngle } from "../camera/criticalSpring";
import { CameraConfig, CameraMode } from "../data/vehicles";
import { LookInput } from "../input/InputFrame";
import { createRaycastHit, PhysicsWorld } from "../physics/PhysicsWorld";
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

	private readonly _lookAtPos = new THREE.Vector3();
	private readonly _offset = new THREE.Vector3();
	private readonly _up = new THREE.Vector3();
	private readonly _lookEuler = new THREE.Euler(0, 0, 0, "YXZ");

	constructor(
		camera: THREE.PerspectiveCamera,
		target: Player,
		look: Readonly<LookInput>,
		physicsWorld: PhysicsWorld | null = null,
	) {
		super();
		this.camera = camera;
		this.target = target;
		this.look = look;
		this.physicsWorld = physicsWorld;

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

	/** Luz da imagem (0–1): só a câmera de inspeção escurece, nos cortes entre tomadas */
	get fade(): number {
		return this.inspection?.fade ?? 1;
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

	/** Volta à câmera do jogo com uma transição */
	stopInspection(): void {
		this.inspection?.leave();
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

		if (rigid) {
			this.updateRigidCamera(config);
			this.camera.fov = (config.fov || 75) * this.zoom;
		} else {
			this.updateChaseCamera(deltaTime, config);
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
		if (look.pointerLocked) {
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

		if (rigid && look.secondsSinceMove > this.AUTO_CENTER_DELAY) {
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
		framing.fov = config.fov || 60;

		this.chase.update(deltaTime, target, framing, this.lookYaw, -this.lookPitch, this.raycast);

		this.camera.up.set(0, 1, 0);
		this.camera.position.copy(this.chase.position);
		this.camera.lookAt(this.chase.lookAt);
		this.camera.fov = this.chase.fov;
	}

	/** Capô e 1ª pessoa: offset e olhar no referencial do mesh do veículo (frente em +Z do modelo) */
	private updateRigidCamera(config: CameraConfig): void {
		const carQuaternion = this.target.getQuaternion();
		if (!carQuaternion) return;
		const carPosition = this.target.getPosition();

		this.camera.up.copy(this._up.set(0, 1, 0).applyQuaternion(carQuaternion));

		this._offset.set(config.offset?.x ?? 0.175, config.offset?.y ?? 0.53, config.offset?.z ?? -0.2);
		this._offset.applyQuaternion(carQuaternion);
		this.camera.position.copy(carPosition).add(this._offset);

		this._lookEuler.set(-this.lookPitch, -this.lookYaw, 0);
		this._lookAtPos.set(0, 0, 20).applyEuler(this._lookEuler).applyQuaternion(carQuaternion);
		this._lookAtPos.add(this.camera.position);
		this.camera.lookAt(this._lookAtPos);
	}
}
