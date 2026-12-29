import * as THREE from "three";

interface VehiclePose {
	readonly position: Readonly<THREE.Vector3>;
	readonly quaternion: Readonly<THREE.Quaternion>;
}

/** Ponto em eixos do chassi: x à frente, y para cima, z à direita (m) */
type Point = readonly [number, number, number];

/** Tomada: a câmera desliza de `from` a `to` olhando de `lookFrom` a `lookTo` */
export interface InspectionShot {
	readonly name: string;
	readonly from: Point;
	readonly to: Point;
	readonly lookFrom: Point;
	readonly lookTo: Point;
	readonly fov: number;
	/** Duração (s) */
	readonly duration: number;
	/** Só faz sentido com o modelo completo (o carro de luz é oco) */
	readonly needsModel?: boolean;
}

/** Medidas do veículo de que as tomadas dependem (m, eixos do chassi) */
export interface InspectionSubject {
	readonly halfLength: number;
	/** Centro da roda dianteira direita */
	readonly wheel: Point;
	/** Olhos do motorista */
	readonly driver: Point;
}

/** Escurecimento de cada lado do corte entre tomadas e volta à câmera do jogo (s) */
const CUT_TIME = 0.35;
const EXIT_TIME = 1.1;

/** Passeio pelos detalhes: roda e disco, suspensão, dianteira, pintura, painel e traseira */
export function createInspectionShots({ halfLength, wheel, driver }: InspectionSubject): InspectionShot[] {
	const [wx, wy, wz] = wheel;
	const [dx, dy, dz] = driver;
	return [
		{
			name: "roda",
			from: [wx + 0.85, wy + 0.12, wz + 0.95],
			to: [wx + 0.3, wy + 0.02, wz + 0.8],
			lookFrom: [wx, wy, wz],
			lookTo: [wx, wy, wz],
			fov: 38,
			duration: 6,
		},
		{
			name: "suspensao",
			from: [wx + 0.62, wy - 0.2, wz - 0.75],
			to: [wx + 0.52, wy - 0.2, wz - 0.45],
			lookFrom: [wx - 0.1, wy + 0.1, wz - 0.2],
			lookTo: [wx - 0.1, wy + 0.16, wz - 0.25],
			fov: 62,
			duration: 5.5,
		},
		{
			name: "dianteira",
			from: [halfLength + 1.7, -0.35, -1.5],
			to: [halfLength + 1.3, -0.25, -0.5],
			lookFrom: [halfLength - 0.4, -0.05, -0.55],
			lookTo: [halfLength - 0.4, -0.05, 0.1],
			fov: 36,
			duration: 6,
		},
		{
			name: "pintura",
			from: [halfLength + 0.4, 0.35, -1.9],
			to: [-halfLength + 1.9, 0.5, -1.8],
			lookFrom: [halfLength - 1.3, 0.12, -0.7],
			lookTo: [-halfLength + 0.5, 0.15, -0.6],
			fov: 40,
			duration: 7.5,
		},
		{
			name: "painel",
			from: [dx + 0.05, dy + 0.02, dz + 0.1],
			to: [dx + 0.3, dy - 0.06, dz + 0.02],
			lookFrom: [dx + 1, dy - 0.3, dz + 0.12],
			lookTo: [dx + 1, dy - 0.3, dz],
			fov: 48,
			duration: 6,
			needsModel: true,
		},
		{
			name: "traseira",
			from: [-halfLength - 2, 0.05, 1.5],
			to: [-halfLength - 1.6, 0.35, -0.6],
			lookFrom: [-halfLength + 0.4, 0, 0.4],
			lookTo: [-halfLength + 0.4, 0, 0],
			fov: 38,
			duration: 6.5,
		},
	];
}

/**
 * Câmera de inspeção: tomadas lentas pelos detalhes do carro, em laço, com cortes por escurecimento.
 * Trabalha por cima da câmera do jogo, que segue atualizada: `leave` devolve o controle a ela com uma transição.
 */
export default class InspectionCamera {
	/** Luz da imagem (0–1): cai a zero no corte entre tomadas */
	fade = 0;
	private index = 0;
	private time = 0;
	private exitTime: number | null = null;
	private readonly position = new THREE.Vector3();
	private readonly rotation = new THREE.Quaternion();
	private readonly target = new THREE.Quaternion();
	private fov = 40;
	private readonly look = new THREE.Vector3();
	private readonly matrix = new THREE.Matrix4();

	constructor(
		private readonly shots: readonly InspectionShot[],
		/** Chamado no começo de cada tomada */
		private readonly onShot: (name: string) => void = () => {},
	) {
		onShot(shots[0].name);
	}

	/** A transição de saída acabou */
	get finished(): boolean {
		return this.exitTime !== null && this.exitTime >= EXIT_TIME;
	}

	get leaving(): boolean {
		return this.exitTime !== null;
	}

	/** Devolve a imagem à câmera do jogo */
	leave(): void {
		this.exitTime ??= 0;
	}

	/**
	 * Substitui a pose que a câmera do jogo acabou de escrever em `camera`.
	 * @param complete o modelo completo já apareceu
	 */
	update(deltaTime: number, camera: THREE.PerspectiveCamera, vehicle: VehiclePose, complete: boolean): void {
		if (this.exitTime === null) {
			this.advance(deltaTime, complete);
			this.pose(vehicle);
			camera.position.copy(this.position);
			camera.quaternion.copy(this.rotation);
			camera.fov = this.fov;
			return;
		}
		this.exitTime += deltaTime;
		const t = THREE.MathUtils.smootherstep(this.exitTime / EXIT_TIME, 0, 1);
		camera.position.lerpVectors(this.position, camera.position, t);
		camera.quaternion.slerpQuaternions(this.rotation, this.target.copy(camera.quaternion), t);
		camera.fov = THREE.MathUtils.lerp(this.fov, camera.fov, t);
		this.fade += (1 - this.fade) * t;
	}

	private advance(deltaTime: number, complete: boolean): void {
		this.time += deltaTime;
		if (this.time >= this.shots[this.index].duration) {
			do this.index = (this.index + 1) % this.shots.length;
			while (this.shots[this.index].needsModel && !complete);
			this.time = 0;
			this.onShot(this.shots[this.index].name);
		}
		const { duration } = this.shots[this.index];
		this.fade = THREE.MathUtils.smoothstep(Math.min(this.time, duration - this.time), 0, CUT_TIME);
	}

	private pose(vehicle: VehiclePose): void {
		const shot = this.shots[this.index];
		const t = this.time / shot.duration;
		place(this.position, shot.from, shot.to, t, vehicle);
		place(this.look, shot.lookFrom, shot.lookTo, t, vehicle);
		this.rotation.setFromRotationMatrix(this.matrix.lookAt(this.position, this.look, UP));
		this.fov = shot.fov;
	}
}

/** Ponto entre `a` e `b`, do chassi para o mundo */
function place(out: THREE.Vector3, a: Point, b: Point, t: number, vehicle: VehiclePose): void {
	out.set(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
	out.applyQuaternion(vehicle.quaternion).add(vehicle.position);
}

const UP = new THREE.Vector3(0, 1, 0);
