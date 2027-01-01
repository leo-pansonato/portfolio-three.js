import * as THREE from "three";
import type { VehiclePose } from "./InspectionCamera";
import { SpringState, stepCriticalSpring } from "./criticalSpring";

/**
 * Câmera parada, a partir do centro da vaga, e para onde olha (m; +X é a frente do carro). Todas ficam do lado direito
 * dele, no corredor: o caminho de uma a outra não passa por dentro de carro nenhum.
 */
const VIEWS = {
	bay: { position: [6.1, 1.3, 2.3], look: [0.1, 0.6, -0.25], fov: 42 },
	tuning: { position: [5.5, 1.25, 3], look: [0.2, 0.35, -0.15], fov: 46 },
	adjust: { position: [6.1, 1.3, 3.2], look: [0.2, 0.55, 0.5], fov: 46 },
	front: { position: [4.4, 1.5, 1.9], look: [1.5, 0.35, 0.1], fov: 44 },
	wheel: { position: [3.3, 0.85, 3.1], look: [1.4, 0.05, 0.7], fov: 42 },
	side: { position: [0.95, 1.05, 3.45], look: [0.75, 0.2, 0], fov: 66 },
	rear: { position: [-4.9, 1.35, 2.5], look: [-1.2, 0.35, 0.1], fov: 44 },
} as const;
export type GarageView = keyof typeof VIEWS;
/** Constantes de tempo da troca de vaga ou de vista (s): a mira sai na frente da câmera, e o caminho parece um arco */
const LOOK_TIME = 0.13;
const MOVE_TIME = 0.19;
/** As vistas de perto chegam mais devagar que a troca de vaga */
const VIEW_SLOWNESS = 1.4;
/** A imagem volta da escuridão depois de um corte (s) */
const FADE_TIME = 0.4;
/** Voo da frente do carro para trás dele (s) e por onde passa, em eixos do chassi (m): pelo corredor entre as vagas */
const EXIT_TIME = 1.9;
const EXIT_PATH = [
	[3.2, 1, 2.9],
	[-3.4, 1.5, 2.9],
] as const;

/**
 * Câmera da garagem: enquadra uma vaga ou uma parte do carro, desliza até outra a qualquer momento e, na saída, contorna o carro até a câmera
 * do jogo. Como a de inspeção, substitui a pose que a câmera do jogo acabou de escrever.
 */
export default class GarageCamera {
	private view: GarageView = "bay";
	/** x, y e z da mira e da câmera (m), e a abertura (°) */
	private readonly look: readonly SpringState[];
	private readonly move: readonly SpringState[];
	private readonly fov: SpringState = { value: VIEWS.bay.fov, velocity: 0 };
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
		private bay: number,
		private readonly reducedMotion = false,
	) {
		const still = () => ({ value: 0, velocity: 0 });
		this.look = [still(), still(), still()];
		this.move = [still(), still(), still()];
		this.follow(0, 0, 0);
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
		if (bay === this.bay) return;
		this.bay = bay;
		this.turn();
	}

	/** Desliza até outra vista da mesma vaga */
	show(view: GarageView): void {
		if (view === this.view) return;
		this.view = view;
		this.turn();
	}

	private turn(): void {
		if (!this.reducedMotion) return;
		this.follow(0, 0, 0);
		this.cut();
	}

	/** Leva a mira e a câmera para a vista; tempo zero chega na hora */
	private follow(deltaTime: number, lookTime: number, moveTime: number): void {
		const { position, look, fov } = VIEWS[this.view];
		for (let axis = 0; axis < 3; axis++) {
			const center = axis === 2 ? this.bay : 0;
			stepCriticalSpring(this.look[axis], look[axis] + center, 0, deltaTime, lookTime);
			stepCriticalSpring(this.move[axis], position[axis] + center, 0, deltaTime, moveTime);
		}
		stepCriticalSpring(this.fov, fov, 0, deltaTime, moveTime);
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
		const slow = this.view === "bay" ? 1 : VIEW_SLOWNESS;
		this.follow(deltaTime, slow * LOOK_TIME, slow * MOVE_TIME);
		const { look, move } = this;
		camera.position.set(move[0].value, move[1].value, move[2].value);
		this.aim.set(look[0].value, look[1].value, look[2].value);
		camera.quaternion.setFromRotationMatrix(this.matrix.lookAt(camera.position, this.aim, UP));
		camera.fov = this.fov.value;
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
		camera.fov = THREE.MathUtils.lerp(this.fov.value, camera.fov, t);
	}
}

const UP = new THREE.Vector3(0, 1, 0);
