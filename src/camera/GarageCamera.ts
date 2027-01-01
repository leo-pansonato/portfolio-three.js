import * as THREE from "three";
import type { VehiclePose } from "./InspectionCamera";
import { SpringState, stepCriticalSpring } from "./criticalSpring";

/** Câmera parada diante do carro, a partir do centro da vaga, e para onde olha (m; +X é a frente do carro) */
const VIEW = { position: [6.1, 1.3, 2.3], look: [0.1, 0.6, -0.25], fov: 42 } as const;
/** Constantes de tempo da troca de vaga (s): a mira sai na frente da câmera, e o caminho parece um arco */
const LOOK_TIME = 0.13;
const MOVE_TIME = 0.19;
/** A imagem volta da escuridão depois de um corte (s) */
const FADE_TIME = 0.4;
/** Voo da frente do carro para trás dele (s) e por onde passa, em eixos do chassi (m): pelo corredor entre as vagas */
const EXIT_TIME = 1.9;
const EXIT_PATH = [
	[3.2, 1, 2.9],
	[-3.4, 1.5, 2.9],
] as const;

/**
 * Câmera da garagem: enquadra uma vaga, desliza até outra a qualquer momento e, na saída, contorna o carro até a câmera
 * do jogo. Como a de inspeção, substitui a pose que a câmera do jogo acabou de escrever.
 */
export default class GarageCamera {
	private target: number;
	private readonly look: SpringState;
	private readonly move: SpringState;
	private fadeTime = 0;
	private exitTime: number | null = null;
	private readonly position = new THREE.Vector3();
	private readonly aim = new THREE.Vector3();
	private readonly gameAim = new THREE.Vector3();
	private readonly path = new THREE.CubicBezierCurve3();
	private readonly start = new THREE.Vector3();
	private readonly startAim = new THREE.Vector3();
	private readonly rotation = new THREE.Quaternion();
	private readonly matrix = new THREE.Matrix4();

	/** @param bay centro da vaga no eixo Z (m) */
	constructor(
		bay: number,
		private readonly reducedMotion = false,
	) {
		this.target = bay;
		this.look = { value: bay, velocity: 0 };
		this.move = { value: bay, velocity: 0 };
	}

	/** Luz da imagem (0–1) */
	get fade(): number {
		return THREE.MathUtils.smoothstep(this.fadeTime, 0, FADE_TIME);
	}

	/** A câmera do jogo já está sozinha na imagem, clara */
	get finished(): boolean {
		return this.handedOver && this.fade === 1;
	}

	/** A imagem já é a da câmera do jogo */
	get handedOver(): boolean {
		return this.exitTime !== null && this.exitTime >= EXIT_TIME;
	}

	/** Desliza até outra vaga; com menos movimento, corta */
	lookAt(bay: number): void {
		if (bay === this.target) return;
		this.target = bay;
		if (!this.reducedMotion) return;
		for (const spring of [this.look, this.move]) Object.assign(spring, { value: bay, velocity: 0 });
		this.cut();
	}

	/** A imagem recomeça do escuro */
	cut(): void {
		this.fadeTime = 0;
	}

	/** Vai para a câmera do jogo; `direct` corta em vez de voar */
	leave(direct: boolean): void {
		if (this.exitTime !== null) return;
		const cuts = direct || this.reducedMotion;
		this.exitTime = cuts ? EXIT_TIME : 0;
		if (cuts) this.cut();
	}

	update(deltaTime: number, camera: THREE.PerspectiveCamera, vehicle: VehiclePose): void {
		this.fadeTime += deltaTime;
		if (this.exitTime !== null) {
			this.updateExit(deltaTime, camera, vehicle);
			return;
		}
		stepCriticalSpring(this.look, this.target, 0, deltaTime, LOOK_TIME);
		stepCriticalSpring(this.move, this.target, 0, deltaTime, MOVE_TIME);
		const { position, look, fov } = VIEW;
		camera.position.set(position[0], position[1], this.move.value + position[2]);
		this.aim.set(look[0], look[1], this.look.value + look[2]);
		camera.quaternion.setFromRotationMatrix(this.matrix.lookAt(camera.position, this.aim, UP));
		camera.fov = fov;
		// de onde o voo de saída parte
		this.start.copy(camera.position);
		this.startAim.copy(this.aim);
	}

	private updateExit(deltaTime: number, camera: THREE.PerspectiveCamera, vehicle: VehiclePose): void {
		this.exitTime! += deltaTime;
		if (this.handedOver) return;
		const t = THREE.MathUtils.smootherstep(this.exitTime! / EXIT_TIME, 0, 1);
		const { path, position, gameAim } = this;
		path.v0.copy(this.start);
		path.v1
			.set(...EXIT_PATH[0])
			.applyQuaternion(vehicle.quaternion)
			.add(vehicle.position);
		path.v2
			.set(...EXIT_PATH[1])
			.applyQuaternion(vehicle.quaternion)
			.add(vehicle.position);
		path.v3.copy(camera.position);
		path.getPoint(t, position);
		// a mira vai do carro ao ponto que a câmera do jogo enquadra, sempre perto dele
		gameAim.set(0, 0, -camera.position.distanceTo(vehicle.position)).applyQuaternion(camera.quaternion);
		gameAim.add(camera.position);
		this.aim.lerpVectors(this.startAim, gameAim, t);
		camera.position.copy(position);
		this.rotation.setFromRotationMatrix(this.matrix.lookAt(position, this.aim, UP));
		camera.quaternion.slerpQuaternions(this.rotation, camera.quaternion, t * t * t);
		camera.fov = THREE.MathUtils.lerp(VIEW.fov, camera.fov, t);
	}
}

const UP = new THREE.Vector3(0, 1, 0);
