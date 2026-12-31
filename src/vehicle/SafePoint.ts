import { SurfaceProbe } from "../world/SurfaceProbe";
import VehiclePhysics from "./VehiclePhysics";

/** Velocidade para a frente a partir da qual o ponto é guardado (m/s): parado, rodando ou em ré ele não muda */
const MIN_SPEED = 2;
/** Distância mínima do centro do carro à borda da via (m): as quatro rodas ficam dentro dela */
const EDGE_MARGIN = 1.2;

/**
 * Último ponto da via em que o carro andava com as quatro rodas no chão, para onde ele volta quando o motorista pede.
 * Onde não há via, o carro é endireitado no próprio lugar.
 */
export default class SafePoint {
	private known = false;
	private readonly position = { x: 0, y: 0, z: 0 };
	/** Sentido em que o carro ia, no plano (unitário) */
	private readonly direction = { x: 1, z: 0 };
	private readonly currentPosition = { x: 0, y: 0, z: 0 };
	private readonly currentVelocity = { x: 0, y: 0, z: 0 };
	private readonly road = { x: 1, z: 0 };

	constructor(
		private readonly physics: VehiclePhysics,
		private readonly surface: SurfaceProbe,
	) {}

	/** A cada passo de física, depois da telemetria */
	step(): void {
		const { forwardSpeed, wheels } = this.physics.telemetry;
		if (!this.surface.roadDirection || forwardSpeed < MIN_SPEED) return;
		for (let i = 0; i < wheels.length; i++) if (!wheels[i].inContact) return;

		const position = this.physics.chassisBody.getPosition(this.currentPosition);
		if (!this.surface.roadDirection(position.x, position.z, EDGE_MARGIN, this.road)) return;
		const velocity = this.physics.chassisBody.getLinearVelocity(this.currentVelocity);
		const sense = velocity.x * this.road.x + velocity.z * this.road.z < 0 ? -1 : 1;
		this.position.x = position.x;
		this.position.y = position.y;
		this.position.z = position.z;
		this.direction.x = sense * this.road.x;
		this.direction.z = sense * this.road.z;
		this.known = true;
	}

	/** O zero do mundo andou (m) */
	shiftOrigin(x: number, z: number): void {
		this.position.x -= x;
		this.position.z -= z;
	}

	/** Esquece o ponto guardado: a pista mudou */
	forget(): void {
		this.known = false;
	}

	/** Põe o carro parado no último ponto seguro, alinhado à via */
	restore(): void {
		if (this.known && this.physics.placeOnSurface(this.position, this.direction)) return;
		const { x, z } = this.physics.forwardDirection();
		if (this.physics.placeOnSurface(this.physics.chassisBody.getPosition(this.currentPosition), { x, z })) return;
		// fora do mundo: de volta à largada
		this.physics.placeOnSurface(VehiclePhysics.START_POSITION, { x: 1, z: 0 });
	}
}
