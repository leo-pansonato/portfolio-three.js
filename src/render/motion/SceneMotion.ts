import * as THREE from "three";
import type { Pose } from "../VehicleView";

/** Tempo de exposição da câmera (s): o rastro de cada ponto é o que ele anda nesse tempo, a qualquer taxa de quadros */
export const SHUTTER = 1 / 90;
/** Giro máximo do rastro de uma roda (rad): além disso os raios já viraram um disco */
const MAX_ARC = 1.3;
/** Giro do rastro em que ele começa a aparecer (rad) */
const MIN_ARC = 0.03;
/** Velocidade da câmera em que o desfoque começa e fica pleno (m/s), e o mesmo para o giro dela (rad/s) */
const START_SPEED = [1.5, 6] as const;
const START_TURN = [0.12, 0.6] as const;
/** Um quadro em que a câmera anda ou gira mais que isto é um corte, não um movimento (m e rad) */
const CUT = { distance: 6, angle: 0.5 };
/** Um carro que anda mais que isto num quadro mudou de lugar (m) */
const TELEPORT = 6;

export const MAX_BOXES = 60;
export const MAX_WHEELS = 36;
export const MAX_SHADOWS = 8;
/** Números por caixa: da caixa à tela, da tela à caixa, da caixa à tela do quadro anterior e, se é um cilindro, altura sobre diâmetro */
export const BOX_STRIDE = 49;
/** Números por roda: da roda à tela e o giro do rastro */
export const WHEEL_STRIDE = 17;
/** Números por sombra: do volume dela à tela, da tela à caixa do carro e o rumo do sol nos eixos da caixa */
export const SHADOW_STRIDE = 35;
/** Até onde uma sombra comprida, de sol baixo, é seguida (metades da caixa) */
const SHADOW_REACH = 8;

/** Caixa que contém um corpo rígido, nos eixos dele (m) */
export interface BoxShape {
	readonly center: THREE.Vector3;
	readonly half: THREE.Vector3;
	/** Só o cilindro de eixo Z e raio `half.x` que encosta no alto dela; o fundo da caixa o corta */
	readonly round?: boolean;
}

/** Roda no mundo: centro, rotação sem o giro e medidas (m) */
export interface WheelShape {
	readonly radius: number;
	readonly width: number;
}

/**
 * O que se mexeu entre o quadro anterior e este: a câmera, os carros e as rodas. Tudo vira matrizes prontas para a placa
 * de vídeo, sem alocar. Com o jogo parado, guarda o último movimento, para a imagem da pausa não mudar.
 */
export default class SceneMotion {
	/** Há o que borrar neste quadro */
	active = false;
	/** Da posição na tela (com profundidade) à posição no quadro anterior, para o que está parado no mundo */
	readonly reproject = new THREE.Matrix4();
	/** Quanto do movimento de um quadro cabe na exposição, já com a entrada suave */
	exposure = 0;
	readonly boxes = new Float32Array(MAX_BOXES * BOX_STRIDE);
	boxCount = 0;
	readonly wheels = new Float32Array(MAX_WHEELS * WHEEL_STRIDE);
	wheelCount = 0;
	readonly shadows = new Float32Array(MAX_SHADOWS * SHADOW_STRIDE);
	shadowCount = 0;
	/** Da tela ao mundo, neste quadro */
	readonly toWorld = new THREE.Matrix4();
	/** Brilhos finos, desenhados por cima da imagem já borrada; aceitam a profundidade em `depthMap` */
	sharp: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | null = null;

	private readonly view = new THREE.Matrix4();
	private readonly toClip = new THREE.Matrix4();
	private readonly toPreviousClip = new THREE.Matrix4();
	private readonly cameraPosition = new THREE.Vector3();
	private readonly cameraRotation = new THREE.Quaternion();
	private readonly lastPosition = new THREE.Vector3();
	private readonly lastRotation = new THREE.Quaternion();
	private readonly lastProjection = new THREE.Matrix4();
	private started = false;
	private cut = true;
	private readonly lastPoses = new Map<number, { position: THREE.Vector3; quaternion: THREE.Quaternion }>();
	private readonly scale = new THREE.Vector3(1, 1, 1);
	private readonly placed = new THREE.Matrix4();
	private readonly box = new THREE.Matrix4();
	private readonly result = new THREE.Matrix4();
	private readonly toSun = new THREE.Vector3();
	private readonly turnBack = new THREE.Quaternion();

	/** Começo do quadro, com a câmera já na pose dele */
	begin(deltaTime: number, camera: THREE.PerspectiveCamera): void {
		const { cameraPosition, cameraRotation, lastPosition, lastRotation, lastProjection, view, scale } = this;
		camera.matrixWorld.decompose(cameraPosition, cameraRotation, scale);
		scale.set(1, 1, 1);
		const moved = cameraPosition.distanceTo(lastPosition);
		const turned = cameraRotation.angleTo(lastRotation);
		this.cut = !this.started || deltaTime <= 0 || moved > CUT.distance || turned > CUT.angle;
		if (this.cut) {
			lastPosition.copy(cameraPosition);
			lastRotation.copy(cameraRotation);
			lastProjection.copy(camera.projectionMatrix);
		}
		this.started = true;

		view.compose(cameraPosition, cameraRotation, scale).invert();
		this.toClip.multiplyMatrices(camera.projectionMatrix, view);
		view.compose(lastPosition, lastRotation, scale).invert();
		this.toPreviousClip.multiplyMatrices(lastProjection, view);
		this.toWorld.copy(this.toClip).invert();
		this.reproject.multiplyMatrices(this.toPreviousClip, this.toWorld);

		const { smoothstep } = THREE.MathUtils;
		const travel = this.cut ? 0 : moved / deltaTime;
		const spin = this.cut ? 0 : turned / deltaTime;
		const strength = Math.max(smoothstep(travel, ...START_SPEED), smoothstep(spin, ...START_TURN));
		this.exposure = this.cut ? 0 : (strength * SHUTTER) / deltaTime;
		this.active = this.exposure > 0;
		this.boxCount = this.wheelCount = this.shadowCount = 0;

		lastPosition.copy(cameraPosition);
		lastRotation.copy(cameraRotation);
		lastProjection.copy(camera.projectionMatrix);
	}

	/**
	 * Um corpo que se mexe por conta própria, na pose deste quadro
	 * @param key o mesmo corpo em todos os quadros
	 */
	addBox(key: number, { position, quaternion }: Pose, { center, half, round }: BoxShape): void {
		let last = this.lastPoses.get(key);
		if (!last) {
			last = {
				position: new THREE.Vector3().copy(position),
				quaternion: new THREE.Quaternion().copy(quaternion),
			};
			this.lastPoses.set(key, last);
		}
		if (this.cut || last.position.distanceTo(position) > TELEPORT) {
			last.position.copy(position);
			last.quaternion.copy(quaternion);
		}
		if (this.exposure > 0 && this.boxCount < MAX_BOXES) {
			const { placed, box, result, boxes, scale } = this;
			const at = BOX_STRIDE * this.boxCount++;
			box.makeScale(half.x, half.y, half.z).setPosition(center);
			placed.compose(position as THREE.Vector3, quaternion as THREE.Quaternion, scale).multiply(box);
			result.multiplyMatrices(this.toClip, placed).toArray(boxes, at);
			result.invert().toArray(boxes, at + 16);
			placed.compose(last.position, last.quaternion, scale).multiply(box);
			result.multiplyMatrices(this.toPreviousClip, placed).toArray(boxes, at + 32);
			boxes[at + 48] = round ? half.y / half.x : 0;
		}
		last.position.copy(position);
		last.quaternion.copy(quaternion);
	}

	/**
	 * Sombra que anda com um corpo: a borda dela não pode borrar com o piso
	 * @param shape caixa de tudo o que projeta a sombra, até o piso
	 * @param sun para onde está o sol, no mundo
	 */
	addShadow({ position, quaternion }: Pose, { center, half }: BoxShape, sun: Readonly<THREE.Vector3>): void {
		if (this.exposure === 0 || this.shadowCount >= MAX_SHADOWS) return;
		const { placed, box, result, shadows, scale, toSun } = this;
		toSun.copy(sun).applyQuaternion(this.turnBack.copy(quaternion).invert()).divide(half);
		if (toSun.y <= 0) return;
		const at = SHADOW_STRIDE * this.shadowCount++;
		box.makeScale(half.x, half.y, half.z).setPosition(center);
		placed.compose(position as THREE.Vector3, quaternion as THREE.Quaternion, scale).multiply(box);
		result
			.multiplyMatrices(this.toClip, placed)
			.invert()
			.toArray(shadows, at + 16);
		toSun.toArray(shadows, at + 32);
		// a caixa e a sombra do alto dela, com folga para o piso inclinado
		const fall = 2.6 / toSun.y;
		const x = THREE.MathUtils.clamp(-toSun.x * fall, -SHADOW_REACH, SHADOW_REACH);
		const z = THREE.MathUtils.clamp(-toSun.z * fall, -SHADOW_REACH, SHADOW_REACH);
		box.makeScale(1 + Math.abs(x) / 2, 1.4, 1 + Math.abs(z) / 2).setPosition(x / 2, -0.4, z / 2);
		result.multiplyMatrices(this.toClip, placed.multiply(box)).toArray(shadows, at);
	}

	/**
	 * Roda que gira em volta do próprio eixo Z
	 * @param spin velocidade de giro (rad/s)
	 */
	addWheel(
		position: Readonly<THREE.Vector3>,
		quaternion: Readonly<THREE.Quaternion>,
		{ radius, width }: WheelShape,
		spin: number,
	): void {
		const arc = Math.min(MAX_ARC, Math.abs(spin) * SHUTTER);
		// parada com o carro andando, ela ainda precisa ficar nítida sobre o piso borrado
		if ((arc < MIN_ARC && this.exposure === 0) || this.wheelCount >= MAX_WHEELS) return;
		const { placed, result, wheels, scale } = this;
		const at = WHEEL_STRIDE * this.wheelCount++;
		placed.compose(position as THREE.Vector3, quaternion as THREE.Quaternion, scale.set(radius, radius, width / 2));
		scale.set(1, 1, 1);
		result.multiplyMatrices(this.toClip, placed).toArray(wheels, at);
		wheels[at + 16] = arc;
		this.active = true;
	}

	/** O zero do mundo andou (m) */
	shiftOrigin(x: number, z: number): void {
		for (const position of [this.lastPosition, ...[...this.lastPoses.values()].map((pose) => pose.position)]) {
			position.x -= x;
			position.z -= z;
		}
	}

	/** Nada a borrar, e o próximo quadro não se compara com os de antes */
	reset(): void {
		this.active = false;
		this.started = false;
		this.exposure = this.boxCount = this.wheelCount = this.shadowCount = 0;
		this.sharp = null;
		this.lastPoses.clear();
	}
}
