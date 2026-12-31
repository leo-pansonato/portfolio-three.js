import RoadPath, { ROW_STEP } from "./RoadPath";

/** Lugar em relação à via (m): ao longo do eixo, desde o começo dele, e ao lado, positivo para a direita */
export interface RoadPlace {
	along: number;
	offset: number;
}

/** Ponto da via no mundo (m), com os sentidos (unitários) em que ela segue e em que fica a direita dela */
export interface RoadPose {
	readonly position: { x: number; y: number; z: number };
	readonly forward: { x: number; y: number; z: number };
	readonly right: { x: number; y: number; z: number };
}

export function createRoadPose(): RoadPose {
	return { position: { x: 0, y: 0, z: 0 }, forward: { x: 1, y: 0, z: 0 }, right: { x: 0, y: 0, z: 1 } };
}

/** Lugar da via mais próximo de um ponto do mundo (m), sem alocar */
export function locateOnRoad(path: RoadPath, x: number, z: number, out: RoadPlace): void {
	path.extendTo(x);
	let row = Math.min(path.rowAt(x), path.rows - 1);
	let ahead = 0;
	// a linha de mesmo x não é a mais próxima numa via inclinada: anda pela tangente até o pé da perpendicular
	for (let i = 0; i < 6; i++) {
		const at = 4 * row;
		ahead = ((x - path.axis[at]) * path.axis[at + 3] - (z - path.axis[at + 1]) * path.axis[at + 2]) / ROW_STEP;
		if (Math.abs(ahead) <= 0.75) break;
		const next = Math.max(0, Math.min(path.rows - 1, row + Math.round(ahead)));
		if (next === row) break;
		row = next;
	}
	const at = 4 * row;
	out.along = (row + ahead) * ROW_STEP;
	out.offset = (x - path.axis[at]) * path.axis[at + 2] + (z - path.axis[at + 1]) * path.axis[at + 3];
}

/** Velocidade no sentido da via (m/s) de quem está em `along` e se move com `velocity` */
export function speedAlong(path: RoadPath, along: number, velocity: { x: number; z: number }): number {
	const at = 4 * Math.max(0, Math.min(path.rows - 1, Math.round(along / ROW_STEP)));
	return velocity.x * path.axis[at + 3] - velocity.z * path.axis[at + 2];
}

/** Superfície da pista num lugar da via, sem alocar */
export function placeOnRoad(path: RoadPath, along: number, offset: number, out: RoadPose): void {
	const exact = Math.max(0, along / ROW_STEP);
	const row = Math.floor(exact);
	const t = exact - row;
	path.extendRows(row + 3);
	const { axis } = path;
	const [here, next] = [4 * row, 4 * (row + 1)];
	const mix = (i: number) => axis[here + i] + t * (axis[next + i] - axis[here + i]);
	const [rightX, rightZ] = [mix(2), mix(3)];
	const bank = path.bank(row) + t * (path.bank(row + 1) - path.bank(row));
	const { position, forward, right } = out;
	position.x = mix(0) + offset * rightX;
	position.y = path.height(exact) - bank * offset;
	position.z = mix(1) + offset * rightZ;
	set(right, rightX, -bank, rightZ);
	const grade = (path.height(exact + 0.5) - path.height(exact)) / (0.5 * ROW_STEP);
	set(forward, rightZ, grade, -rightX);
}

function set(out: { x: number; y: number; z: number }, x: number, y: number, z: number): void {
	const scale = 1 / Math.sqrt(x * x + y * y + z * z);
	out.x = x * scale;
	out.y = y * scale;
	out.z = z * scale;
}
