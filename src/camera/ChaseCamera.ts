import * as THREE from "three";
import { SpringState, stepCriticalSpring, wrapAngle } from "./criticalSpring";

/** Parâmetros da câmera de perseguição; tempos em s, distâncias em m, velocidades em m/s */
export interface ChaseCameraSettings {
	/** Constante de tempo da mola do rumo; só suaviza transições, sem atraso em curva constante */
	readonly headingTimeConstant: number;
	/** Atraso aparente na curva: rumo atrás da frente do chassi por taxa de guinada (s), mostra a lateral de fora */
	readonly turnLeadTime: number;
	/** Limite do atraso (rad) */
	readonly maxTurnLead: number;
	/** Faixa de velocidade de avanço (m/s) em que o atraso entra; parado e em ré não há */
	readonly turnLeadMinSpeed: number;
	readonly turnLeadFullSpeed: number;
	/** Folga entre a câmera e o obstáculo atingido pelo raio */
	readonly collisionMargin: number;
	/** Distância mínima da câmera ao ponto de mira quando há obstáculo */
	readonly minDistance: number;
	/** Constante de tempo do afastamento depois que o obstáculo sai do caminho */
	readonly collisionRecoveryTimeConstant: number;
	/** Altura mínima da câmera sobre o piso */
	readonly groundClearance: number;
	/** Constante de tempo com que a câmera acompanha o relevo */
	readonly reliefTimeConstant: number;
	/** Maior inclinação que a câmera acompanha (m por m) */
	readonly maxSlope: number;
	/** Até onde ela olha à frente do carro: tempo (s) e limites (m) */
	readonly lookAheadTime: number;
	readonly minLookAhead: number;
	readonly maxLookAhead: number;
}

export const DEFAULT_CHASE_CAMERA_SETTINGS: ChaseCameraSettings = {
	headingTimeConstant: 0.15,
	turnLeadTime: 0.25,
	maxTurnLead: 0.3,
	turnLeadMinSpeed: 1,
	turnLeadFullSpeed: 5,
	collisionMargin: 0.25,
	minDistance: 1,
	collisionRecoveryTimeConstant: 0.4,
	groundClearance: 0.5,
	reliefTimeConstant: 0.25,
	maxSlope: 0.25,
	lookAheadTime: 0.7,
	minLookAhead: 6,
	maxLookAhead: 25,
};

/** Veículo seguido, em eixos do mundo; o chassi tem a frente em +X local (ADR-0002) */
export interface ChaseTarget {
	/** Pivô da câmera (m) */
	readonly position: Readonly<THREE.Vector3>;
	readonly quaternion: Readonly<THREE.Quaternion>;
	/** Velocidade linear (m/s) */
	readonly velocity: Readonly<THREE.Vector3>;
	/** Velocidade angular (rad/s) */
	readonly angularVelocity: Readonly<THREE.Vector3>;
}

/** Enquadramento do veículo (m, graus) */
export interface ChaseFraming {
	/** Distância da câmera ao pivô */
	distance: number;
	/** Altura da câmera acima do pivô */
	height: number;
	/** Altura do ponto de mira acima do pivô */
	lookAtHeight: number;
	/** FOV vertical */
	fov: number;
}

/** Raio contra o cenário: distância (m) ao primeiro obstáculo, ou null. `direction` é unitária. */
export type CameraRaycast = (
	origin: Readonly<THREE.Vector3>,
	direction: Readonly<THREE.Vector3>,
	maxDistance: number,
) => number | null;

/** Altura do piso em (x, z) que não passe de `maxY` (m), ou null se não há */
export type GroundHeight = (x: number, z: number, maxY: number) => number | null;

/** Altura acima do carro até onde se procura piso (m): não escolhe a ponte que passa por cima */
const GROUND_REACH = 4;

/**
 * Câmera de perseguição em 3ª pessoa, sem DOM nem cena: órbita rígida em volta do pivô (distância, altura e FOV fixos),
 * alinhada à frente do chassi e atrasada para fora da curva pela guinada. Só o rumo tem mola (crítica, forma fechada, independente do FPS), com a guinada
 * do carro como antecipação de taxa, então numa curva constante não há atraso. Colisão por raio do ponto de mira até a câmera.
 * No relevo, a altura acompanha a inclinação do piso entre a câmera e o carro, e a mira sobe ou desce com o que vem à frente.
 * Ângulos do jogador: `orbitYaw` positivo olha para a direita, `orbitElevation` positivo eleva a câmera (rad).
 */
export default class ChaseCamera {
	/** Saída: posição da câmera (m) */
	readonly position = new THREE.Vector3();
	/** Saída: ponto para onde a câmera olha (m) */
	readonly lookAt = new THREE.Vector3();
	/** Saída: FOV vertical (graus) */
	fov = 60;

	private readonly settings: ChaseCameraSettings;
	private needsSnap = true;
	private readonly heading: SpringState = { value: 0, velocity: 0 };
	private collisionDistance = Infinity;
	/** Inclinação do piso da câmera ao carro, e quanto a do trecho à frente difere dela (m por m) */
	private readonly slope: SpringState = { value: 0, velocity: 0 };
	private readonly slopeChange: SpringState = { value: 0, velocity: 0 };

	private readonly _forward = new THREE.Vector3();
	private readonly _direction = new THREE.Vector3();

	constructor(settings: ChaseCameraSettings = DEFAULT_CHASE_CAMERA_SETTINGS) {
		this.settings = settings;
	}

	/** Próximo update alinha a câmera direto ao carro, sem mola (troca de modo, teleporte, troca de veículo) */
	reset(): void {
		this.needsSnap = true;
	}

	/** Distância atual liberada pela colisão (m); Infinity sem obstáculo registrado */
	get obstructedDistance(): number {
		return this.collisionDistance;
	}

	/**
	 * Avança a câmera por dt (s) de quadro
	 * @param raycast consulta ao cenário; sem ela, não há colisão
	 * @param ground consulta ao piso; sem ela, o piso é plano
	 */
	update(
		dt: number,
		target: ChaseTarget,
		framing: Readonly<ChaseFraming>,
		orbitYaw: number,
		orbitElevation: number,
		raycast?: CameraRaycast,
		ground?: GroundHeight,
	): void {
		const s = this.settings;
		const headingTarget = this.headingOf(target);
		const snap = this.needsSnap;

		if (this.needsSnap) {
			this.heading.value = headingTarget;
			this.heading.velocity = 0;
			this.collisionDistance = Infinity;
			this.needsSnap = false;
		} else {
			const yawRate = -target.angularVelocity.y;
			const unwrapped = this.heading.value + wrapAngle(headingTarget - this.heading.value);
			stepCriticalSpring(this.heading, unwrapped, yawRate, dt, s.headingTimeConstant, 1);
			this.heading.value = wrapAngle(this.heading.value);
		}

		const pivot = target.position;
		const view = this.heading.value + orbitYaw;
		const horizontalDistance = framing.distance * Math.cos(orbitElevation);
		this.lookAt.set(pivot.x, pivot.y + framing.lookAtHeight, pivot.z);
		this.position.set(
			pivot.x - Math.cos(view) * horizontalDistance,
			pivot.y + framing.height + framing.distance * Math.sin(orbitElevation),
			pivot.z - Math.sin(view) * horizontalDistance,
		);
		this.fov = framing.fov;

		if (ground) this.followRelief(dt, target, orbitYaw, horizontalDistance, snap, ground);
		if (raycast) this.resolveCollision(dt, raycast);
	}

	/** Acompanha a inclinação do piso, antecipa a do trecho à frente e nunca chega perto demais do chão */
	private followRelief(
		dt: number,
		target: ChaseTarget,
		orbitYaw: number,
		distance: number,
		snap: boolean,
		ground: GroundHeight,
	): void {
		const s = this.settings;
		const { position: pivot, velocity } = target;
		const maxY = pivot.y + GROUND_REACH;
		const under = ground(pivot.x, pivot.z, maxY);
		const behind = ground(this.position.x, this.position.z, maxY);
		let slope = 0;
		let change = 0;
		if (under !== null && behind !== null) {
			slope = THREE.MathUtils.clamp((under - behind) / distance, -s.maxSlope, s.maxSlope);
			// na curva, o trecho à frente está no arco que o carro descreve
			const time = s.lookAheadTime;
			const reach = THREE.MathUtils.clamp(
				Math.hypot(velocity.x, velocity.z) * time,
				s.minLookAhead,
				s.maxLookAhead,
			);
			const heading = this.heading.value - 0.5 * target.angularVelocity.y * time;
			const ahead = ground(pivot.x + Math.cos(heading) * reach, pivot.z + Math.sin(heading) * reach, maxY);
			// olhando para o lado ou para trás, o que vem à frente não interessa
			const facing = Math.max(0, Math.cos(orbitYaw)) ** 2;
			if (ahead !== null)
				change = facing * THREE.MathUtils.clamp((ahead - under) / reach - slope, -s.maxSlope, s.maxSlope);
		}
		if (snap) {
			this.slope.value = slope;
			this.slopeChange.value = change;
			this.slope.velocity = this.slopeChange.velocity = 0;
		} else {
			stepCriticalSpring(this.slope, slope, 0, dt, s.reliefTimeConstant);
			stepCriticalSpring(this.slopeChange, change, 0, dt, s.reliefTimeConstant);
		}
		this.position.y -= this.slope.value * distance;
		// metade da diferença: o carro continua no quadro
		this.lookAt.y += 0.5 * this.slopeChange.value * distance;
		if (behind !== null) this.position.y = Math.max(this.position.y, behind + s.groundClearance);
	}

	/** Rumo (rad, a partir de +X girando para +Z): frente do chassi, atrasada para fora da curva em marcha */
	private headingOf(target: ChaseTarget): number {
		const s = this.settings;
		const forward = this._forward.set(1, 0, 0).applyQuaternion(target.quaternion);
		const chassisHeading =
			Math.hypot(forward.x, forward.z) > 0.1 ? Math.atan2(forward.z, forward.x) : this.heading.value;

		const velocity = target.velocity;
		const forwardSpeed = velocity.x * forward.x + velocity.z * forward.z;
		const weight = THREE.MathUtils.smoothstep(forwardSpeed, s.turnLeadMinSpeed, s.turnLeadFullSpeed);
		const yawRate = -target.angularVelocity.y;
		const lead = THREE.MathUtils.clamp(yawRate * s.turnLeadTime, -s.maxTurnLead, s.maxTurnLead);
		return chassisHeading - weight * lead;
	}

	/** Aproxima na hora quando o raio do ponto de mira até a câmera bate no cenário; afasta suave depois */
	private resolveCollision(dt: number, raycast: CameraRaycast): void {
		const s = this.settings;
		const direction = this._direction.subVectors(this.position, this.lookAt);
		const length = direction.length();
		if (length < 1e-6) return;
		direction.divideScalar(length);

		const hit = raycast(this.lookAt, direction, length + s.collisionMargin);
		const allowed = hit === null ? length : Math.min(length, Math.max(s.minDistance, hit - s.collisionMargin));
		if (allowed < this.collisionDistance) {
			this.collisionDistance = allowed;
		} else {
			this.collisionDistance +=
				(allowed - this.collisionDistance) * (1 - Math.exp(-dt / s.collisionRecoveryTimeConstant));
		}
		this.position.copy(this.lookAt).addScaledVector(direction, Math.min(length, this.collisionDistance));
	}
}
