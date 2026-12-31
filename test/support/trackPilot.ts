import { RoadStrip } from "../../src/world/road/RoadStrip";
import { VehicleRig } from "./vehicleRig";

/** Aceleração lateral que o comando inteiro pede (m/s²), arredondada para os dois carros */
const FULL_LATERAL = 10;

/**
 * Comando do volante (−1 a 1) para passar por um ponto à frente: a curva até ele tem raio distância/(2·ângulo)
 * @param error ângulo da frente do carro até o ponto (rad; positivo à direita)
 * @param distance distância até ele (m)
 */
export function steerToward(error: number, distance: number, speed: number): number {
	return Math.max(-1, Math.min(1, (2 * speed * speed * error) / (distance * FULL_LATERAL)));
}

/** Piloto simples: aponta para um ponto do eixo à frente e mantém uma velocidade (m/s) */
export class TrackPilot {
	/** Linha da grade mais próxima do carro */
	row: number;
	/** Distância do carro ao eixo (m; positiva à direita) */
	offset = 0;
	private readonly position = { x: 0, y: 0, z: 0 };
	private readonly rotation = { x: 0, y: 0, z: 0, w: 1 };

	constructor(
		private readonly strip: RoadStrip,
		private readonly rig: VehicleRig,
	) {
		this.row = 0;
		let best = Infinity;
		const p = rig.physics.chassisBody.getPosition(this.position);
		for (let row = 0; row < strip.rows; row++) {
			const distance = Math.hypot(strip.axis[row * 4] - p.x, strip.axis[row * 4 + 1] - p.z);
			if (distance < best) [best, this.row] = [distance, row];
		}
	}

	/** Metros percorridos desde a linha `from` */
	distanceFrom(from: number): number {
		return ((this.row - from + this.strip.rows) % this.strip.rows) * this.strip.rowStep;
	}

	step(targetSpeed: number): void {
		const { axis, rows, rowStep } = this.strip;
		const p = this.rig.physics.chassisBody.getPosition(this.position);
		const along = (row: number) => {
			const a = row * 4;
			// a frente da via é a direita girada −90°
			return (p.x - axis[a]) * axis[a + 3] - (p.z - axis[a + 1]) * axis[a + 2];
		};
		while (along((this.row + 1) % rows) > 0) this.row = (this.row + 1) % rows;
		const a = this.row * 4;
		this.offset = (p.x - axis[a]) * axis[a + 2] + (p.z - axis[a + 1]) * axis[a + 3];

		const speed = this.rig.physics.forwardSpeed();
		const lookahead = 6 + 0.5 * speed;
		const ahead = ((this.row + Math.round(lookahead / rowStep)) % rows) * 4;
		const q = this.rig.physics.chassisBody.getRotation(this.rotation);
		const heading = Math.atan2(2 * (q.x * q.z - q.w * q.y), 1 - 2 * (q.y * q.y + q.z * q.z));
		const bearing = Math.atan2(axis[ahead + 1] - p.z, axis[ahead] - p.x);
		const error = Math.atan2(Math.sin(bearing - heading), Math.cos(bearing - heading));
		Object.assign(this.rig.input, { throttle: speed < targetSpeed, brake: speed > targetSpeed + 1.5 });
		this.rig.analog.steer = steerToward(error, lookahead, speed);
	}
}
