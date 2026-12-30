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
	/** Centro da lanterna traseira direita */
	readonly tailLight: Point;
}

/** Escurecimento de cada lado do corte entre tomadas e volta à câmera do jogo (s) */
const CUT_TIME = 0.35;
/** Preto mantido na troca pedida por `cut` (s) */
const BLACK_TIME = 0.08;
/** A troca só acontece com a tomada já vista por este tempo e com este tempo ainda pela frente (s) */
const MIN_TIME_BEFORE_CUT = 2.2;
const MIN_TIME_AFTER_CUT = 3.5;
const EXIT_TIME = 1.1;
/** Raio em que a câmera não encosta no carro ao contorná-lo (m) */
const ORBIT_CLEARANCE = 3.2;

/** Passeio pelos detalhes: roda e disco, lanterna, dianteira, pintura, painel e traseira */
export function createInspectionShots({ halfLength, wheel, driver, tailLight }: InspectionSubject): InspectionShot[] {
	const [wx, wy, wz] = wheel;
	const [dx, dy, dz] = driver;
	const [tx, ty, tz] = tailLight;
	return [
		{
			name: "roda",
			from: [wx + 0.85, wy + 0.12, wz + 0.95],
			to: [wx + 0.3, wy + 0.02, wz + 0.8],
			lookFrom: [wx, wy, wz],
			lookTo: [wx, wy, wz],
			fov: 38,
			duration: 8,
		},
		{
			name: "lanterna",
			from: [tx - 0.5, ty + 0.14, tz + 0.5],
			to: [tx - 0.56, ty + 0.04, tz - 0.12],
			lookFrom: [tx, ty, tz + 0.02],
			lookTo: [tx, ty, tz - 0.03],
			fov: 36,
			duration: 6.5,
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
	/** Andamento do escurecimento pedido por `cut` (s); null = nenhum */
	private dip: number | null = null;
	/** Quem espera o corte pedido por `cut`: recebe se a imagem chegou ao preto */
	private onCut: ((black: boolean) => void) | null = null;
	private readonly position = new THREE.Vector3();
	private readonly rotation = new THREE.Quaternion();
	private readonly target = new THREE.Quaternion();
	private fov = 40;
	private readonly look = new THREE.Vector3();
	private readonly aim = new THREE.Vector3();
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

	/**
	 * Escurece assim que a tomada tiver sido vista, sem interromper o movimento dela; perto do fim, aproveita o corte
	 * para a próxima. Resolve `true` com a imagem preta, a hora de trocar o que está em cena sem ninguém ver, ou
	 * `false` se o passeio acabou antes.
	 */
	cut(): Promise<boolean> {
		if (this.leaving) return Promise.resolve(false);
		return new Promise((resolve) => (this.onCut = resolve));
	}

	/** Devolve a imagem à câmera do jogo */
	leave(): void {
		this.exitTime ??= 0;
		this.finishCut(false);
	}

	private finishCut(black: boolean): void {
		this.onCut?.(black);
		this.onCut = null;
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
		if (this.finished) {
			this.fade = 1;
			return;
		}
		const t = THREE.MathUtils.smootherstep(this.exitTime / EXIT_TIME, 0, 1);
		// a mira vai do detalhe ao ponto que a câmera do jogo enquadra, à distância do carro: ele não sai de vista
		const reach = camera.position.distanceTo(vehicle.position);
		this.aim.set(0, 0, -reach).applyQuaternion(camera.quaternion).add(camera.position);
		this.aim.lerpVectors(this.look, this.aim, t);
		orbit(camera.position, this.position, camera.position, vehicle.position, t);
		this.rotation.setFromRotationMatrix(this.matrix.lookAt(camera.position, this.aim, UP));
		// só no fim, para casar com câmeras inclinadas (capô e 1ª pessoa)
		camera.quaternion.slerpQuaternions(this.rotation, this.target.copy(camera.quaternion), t * t * t);
		camera.fov = THREE.MathUtils.lerp(this.fov, camera.fov, t);
		this.fade += (1 - this.fade) * t;
	}

	private advance(deltaTime: number, complete: boolean): void {
		this.time += deltaTime;
		if (this.time >= this.shots[this.index].duration) {
			do this.index = (this.index + 1) % this.shots.length;
			while (this.shots[this.index].needsModel && !complete);
			this.time = 0;
			this.dip = null;
			this.finishCut(true);
			this.onShot(this.shots[this.index].name);
		}
		const remaining = this.shots[this.index].duration - this.time;
		if (this.dip !== null) this.advanceDip(this.dip, deltaTime);
		else if (this.onCut && this.time >= MIN_TIME_BEFORE_CUT && remaining >= MIN_TIME_AFTER_CUT) this.dip = 0;
		const fromBlack =
			this.dip === null ? CUT_TIME : Math.abs(this.dip - CUT_TIME - BLACK_TIME / 2) - BLACK_TIME / 2;
		this.fade = THREE.MathUtils.smoothstep(Math.min(this.time, remaining, fromBlack), 0, CUT_TIME);
	}

	private advanceDip(before: number, deltaTime: number): void {
		const now = before + deltaTime;
		if (before < CUT_TIME && now >= CUT_TIME) {
			this.dip = CUT_TIME;
			this.finishCut(true);
		} else {
			this.dip = now < 2 * CUT_TIME + BLACK_TIME ? now : null;
		}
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

/** Vai de `from` a `to` contornando `center` no plano do piso: em linha reta, a câmera atravessaria o carro */
function orbit(
	out: THREE.Vector3,
	from: Readonly<THREE.Vector3>,
	to: Readonly<THREE.Vector3>,
	center: Readonly<THREE.Vector3>,
	t: number,
): void {
	const { lerp, euclideanModulo } = THREE.MathUtils;
	const start = Math.atan2(from.z - center.z, from.x - center.x);
	const end = Math.atan2(to.z - center.z, to.x - center.x);
	const angle = start + (euclideanModulo(end - start + Math.PI, 2 * Math.PI) - Math.PI) * t;
	const near = Math.hypot(from.x - center.x, from.z - center.z);
	const far = Math.hypot(to.x - center.x, to.z - center.z);
	// abre o arco quando uma das pontas está sobre ou sob o carro
	const radius = lerp(near, far, t) + Math.max(0, ORBIT_CLEARANCE - Math.min(near, far)) * Math.sin(Math.PI * t);
	out.set(center.x + radius * Math.cos(angle), lerp(from.y, to.y, t), center.z + radius * Math.sin(angle));
}

/** Ponto entre `a` e `b`, do chassi para o mundo */
function place(out: THREE.Vector3, a: Point, b: Point, t: number, vehicle: VehiclePose): void {
	out.set(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
	out.applyQuaternion(vehicle.quaternion).add(vehicle.position);
}

const UP = new THREE.Vector3(0, 1, 0);
