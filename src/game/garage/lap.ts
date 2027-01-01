import { testTrack } from "../../data/world/testTrack";
import { VehicleDefinition } from "../../data/vehicles/types";
import type { PhysicsWorld } from "../../physics/PhysicsWorld";
import { STANDARD_GRAVITY } from "../../vehicle/VehicleTelemetry";
import FlatSurface from "../../world/FlatSurface";
import { buildRoadStrip, MATERIAL_CHANNELS, RoadStrip } from "../../world/road/RoadStrip";
import RoadSurface from "../../world/road/RoadSurface";
import { createTestDrive, STEP } from "./testDrive";

/** Quanto do limite medido o piloto usa em curva e na freada: a folga de quem repete a volta sem errar */
const CORNER_USE = 0.85;
const BRAKE_USE = 0.7;
/** Linhas de cada lado usadas para medir a curva */
const CURVE_SPAN = 4;
/** O carro ocupa estas colunas da grade de cada lado do eixo; vale a pior aderência entre elas */
const CAR_COLUMNS = 2;
/** O piloto mira um ponto do eixo à frente (m; m por m/s) */
const LOOKAHEAD = { base: 5, perSpeed: 0.3 };
/** Pedal para cada m/s de diferença até a velocidade planejada */
const PEDAL_GAIN = 0.5;

/** A mesma pista serve a todas as voltas; montada na primeira */
let track: RoadSurface | null = null;

/**
 * Uma volta na pista de prova, com largada parada, as ajudas ligadas e sempre o mesmo piloto: o tempo é a medida do
 * carro inteiro (docs/planejamento-jogo/10, "Classes").
 * @param cornering aceleração lateral do carro no asfalto (m/s²)
 * @param braking desaceleração do carro no asfalto (m/s²)
 * @returns tempo da volta (s)
 */
export function* driveLap(
	world: PhysicsWorld,
	definition: VehicleDefinition,
	cornering: number,
	braking: number,
): Generator<void, number> {
	track ??= new RoadSurface(buildRoadStrip(testTrack), new FlatSurface(1000));
	const { axis, rows, rowStep } = track.strip;
	const plan = planLap(track.strip, cornering, braking);
	const { physics, input, run, dispose } = createTestDrive(world, track, definition);
	const position = { x: 0, y: 0, z: 0 };
	/** Quanto o carro já passou da linha (m) */
	const past = (row: number) => {
		const a = row * 4;
		// a frente da via é a direita girada −90°
		return (position.x - axis[a]) * axis[a + 3] - (position.z - axis[a + 1]) * axis[a + 2];
	};

	yield* run((steps) => steps >= 60);
	physics.chassisBody.getPosition(position);
	// a largada é no começo da reta, que passa da última linha para a primeira
	let row = 0;
	while (past(row + 1) > 0) row++;
	let rowsDone = 0;
	const steps = yield* run(() => {
		physics.chassisBody.getPosition(position);
		while (past((row + 1) % rows) > 0) {
			row = (row + 1) % rows;
			rowsDone++;
		}
		const speed = physics.forwardSpeed();
		const ahead = ((row + Math.round((LOOKAHEAD.base + LOOKAHEAD.perSpeed * speed) / rowStep)) % rows) * 4;
		const toX = axis[ahead] - position.x;
		const toZ = axis[ahead + 1] - position.z;
		const forward = physics.forwardDirection();
		const distanceSquared = toX * toX + toZ * toZ;
		// curvatura do arco até o ponto: 2 · sen(ângulo até ele) ÷ distância
		const curvature = (2 * (forward.x * toZ - forward.z * toX)) / distanceSquared;
		input.steer = clamp((speed * speed * curvature) / cornering, -1);
		const missing = PEDAL_GAIN * (plan[(row + 2) % rows] - speed);
		input.throttle = clamp(missing, 0);
		input.brake = clamp(-missing, 0);
		return rowsDone >= rows;
	});
	dispose();
	return steps * STEP;
}

function clamp(value: number, min: number): number {
	return Math.max(min, Math.min(1, value));
}

/**
 * Velocidade que o piloto busca em cada linha da pista (m/s): o limite de cada curva e, antes dela, o da freada até lá
 */
function planLap(strip: RoadStrip, cornering: number, braking: number): Float64Array {
	const { axis, columns, heights, materials, offsets, rows, rowStep } = strip;
	const middle = (columns - 1) / 2;
	const speeds = new Float64Array(rows);
	const grips = new Float64Array(rows);
	for (let row = 0; row < rows; row++) {
		const before = ((row - CURVE_SPAN + rows) % rows) * 4;
		const after = ((row + CURVE_SPAN) % rows) * 4;
		// giro do vetor da direita entre as duas linhas: o seno do ângulo, com sinal (positivo para a direita)
		const turn = axis[before + 2] * axis[after + 3] - axis[before + 3] * axis[after + 2];
		const curvature = Math.abs(turn) / (2 * CURVE_SPAN * rowStep);
		let grip = Infinity;
		for (let column = middle - CAR_COLUMNS; column <= middle + CAR_COLUMNS; column++)
			grip = Math.min(grip, materials[(row * columns + column) * MATERIAL_CHANNELS]);
		grips[row] = grip;
		const left = row * columns + middle - 1;
		const bank = (heights[left] - heights[left + 2]) / (offsets[left + 2] - offsets[left]);
		const lateral = CORNER_USE * cornering * grip + Math.sign(turn) * bank * STANDARD_GRAVITY;
		speeds[row] = Math.sqrt(Math.max(1, lateral) / Math.max(curvature, 1e-5));
	}
	// duas voltas para trás: a freada da primeira curva pode começar antes da linha 0
	for (let i = 2 * rows - 1; i >= 0; i--) {
		const row = i % rows;
		const next = speeds[(row + 1) % rows];
		speeds[row] = Math.min(speeds[row], Math.sqrt(next * next + 2 * BRAKE_USE * braking * grips[row] * rowStep));
	}
	return speeds;
}
