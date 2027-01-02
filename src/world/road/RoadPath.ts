import { cos, sin } from "../../core/math";
import { random } from "../../core/random";
import { COUNTRY_ROAD, RoadShape } from "../../data/world/roads";
import { ROAD_SYSTEM } from "../randomSystems";
import Relief from "../terrain/Relief";
import Hills from "./Hills";
import { SLOT_ROWS } from "./landforms";

/** Distância entre linhas da via (m) */
export const ROW_STEP = 2;
/** Rumo máximo em relação a +X (rad): a via sempre avança, então nunca cruza a si mesma */
export const MAX_HEADING = (70 * Math.PI) / 180;
/** Onde a via começa (x, m) */
export const PATH_START_X = -600;

/** Reta de saída (m) */
const FIRST_STRAIGHT = 850;
/** A cada quanto o jeito da via muda, de travada (0) a veloz (1) (m) */
const MOOD_LENGTH = 2500;
const CANDIDATES = 8;
const MAX_SAME_SIDE = 3;
/** Limite da superelevação (tangente) */
const MAX_BANK = 0.07;

/** Pontos do perfil: um a cada tantas linhas; a altura mira a média do relevo tantos pontos à frente */
const KNOT_ROWS = 32;
const KNOT_STEP = KNOT_ROWS * ROW_STEP;
const KNOT_SMOOTHING = 2;
const KNOT_LOOKAHEAD = 3;

/** Reta ou curva: curvatura (1/m; positiva para a direita) que entra e sai em rampa */
interface Section {
	readonly length: number;
	readonly curvature: number;
	readonly ramp: number;
}

function lerp([a, b]: readonly [number, number], t: number): number {
	return a + t * (b - a);
}

/**
 * Eixo da estrada sem fim, em linhas a cada 2 m a partir do começo dela. Alterna retas e curvas escolhidas entre
 * sorteadas pelo relevo à frente; raio, rumo e inclinação ficam dentro dos limites por construção. Cresce sob demanda e
 * depende só da semente: pedir aos poucos ou de uma vez dá o mesmo resultado.
 */
export default class RoadPath {
	/** Linhas já traçadas */
	rows = 0;
	/** Por linha: x, z e vetor unitário para a direita (x, z) */
	axis = new Float64Array(4 * 4096);
	/** Por linha (1/m; positiva para a direita) */
	private curvatures = new Float64Array(4096);
	/** Ladeiras e dunas, por cima do perfil */
	readonly hills: Hills;
	/** Altura dos pontos do perfil (m), sem as ladeiras: ele é a B-spline cúbica deles */
	private readonly knots = [0];
	private grade = 0;

	private x = PATH_START_X;
	private z: number;
	private heading = 0;
	private section: Section = { length: FIRST_STRAIGHT, curvature: 0, ramp: 1 };
	private sectionRow = 0;
	private sectionIndex = 0;
	/** Curvas seguidas para o mesmo lado: quantas, com o sinal do lado */
	private sameSide = 0;

	constructor(
		private readonly seed: number,
		private readonly relief: Relief,
		private readonly shape: RoadShape = COUNTRY_ROAD,
	) {
		this.z = shape.startZ;
		this.hills = new Hills(seed, this, shape, relief.biomes);
		this.addRow(0);
	}

	/** Traça até haver pelo menos `count` linhas, com perfil e ladeiras */
	extendRows(count: number): void {
		this.extendProfile(count);
		// a ladeira de um trecho depende do perfil dele inteiro
		this.hills.slot(Math.floor(count / SLOT_ROWS));
	}

	/** O mesmo, ainda sem decidir as ladeiras */
	extendProfile(count: number): void {
		const knot = Math.floor(count / KNOT_ROWS) + 2;
		this.traceRows(count);
		while (this.knots.length <= knot) this.addKnot();
	}

	/** Traça até a via passar de `x` (m) */
	extendTo(x: number): void {
		while (this.axis[4 * (this.rows - 1)] <= x) this.advance();
	}

	/** Primeira linha com x maior ou igual ao dado (m), entre as já traçadas */
	rowAt(x: number): number {
		let low = 0;
		let high = this.rows;
		while (low < high) {
			const middle = (low + high) >> 1;
			if (this.axis[4 * middle] < x) low = middle + 1;
			else high = middle;
		}
		return low;
	}

	/** Altura do eixo (m) numa linha, inteira ou não, já coberta por `extendRows` */
	height(row: number): number {
		return this.profile(row) + this.hills.height(row);
	}

	/** Altura do eixo sem as ladeiras (m) */
	profile(row: number): number {
		const along = row / KNOT_ROWS;
		const knot = Math.floor(along);
		const t = along - knot;
		const s = 1 - t;
		const before = this.knots[Math.max(0, knot - 1)];
		return (
			(s * s * s * before +
				(3 * t * t * t - 6 * t * t + 4) * this.knots[knot] +
				(3 * s * s * s - 6 * s * s + 4) * this.knots[knot + 1] +
				t * t * t * this.knots[knot + 2]) /
			6
		);
	}

	/** Superelevação (tangente; positiva com o lado direito mais baixo) */
	bank(row: number): number {
		const curvature = this.curvatures[row];
		return (MAX_BANK * curvature) / (Math.abs(curvature) + this.shape.halfBankCurvature);
	}

	private traceRows(count: number): void {
		while (this.rows < count) this.advance();
	}

	private advance(): void {
		const { length, curvature, ramp } = this.section;
		const at = (this.sectionRow + 0.5) * ROW_STEP;
		const now = curvature * Math.max(0, Math.min(1, at / ramp, (length - at) / ramp));
		// meio passo: o vetor de avanço é a tangente no ponto médio
		const middle = this.heading + 0.5 * now * ROW_STEP;
		this.x += cos(middle) * ROW_STEP;
		this.z += sin(middle) * ROW_STEP;
		this.heading += now * ROW_STEP;
		this.addRow(now);
		if (++this.sectionRow * ROW_STEP >= length) {
			this.section = this.nextSection();
			this.sectionRow = 0;
		}
	}

	private addRow(curvature: number): void {
		if (this.rows === this.curvatures.length) {
			const [axis, curvatures] = [this.axis, this.curvatures];
			this.axis = new Float64Array(2 * axis.length);
			this.axis.set(axis);
			this.curvatures = new Float64Array(2 * curvatures.length);
			this.curvatures.set(curvatures);
		}
		const at = 4 * this.rows;
		this.axis[at] = this.x;
		this.axis[at + 1] = this.z;
		this.axis[at + 2] = -sin(this.heading);
		this.axis[at + 3] = cos(this.heading);
		this.curvatures[this.rows++] = curvature;
	}

	/** Entre algumas opções sorteadas, a que sobe e desce menos sem insistir no mesmo lado nem se afastar do rumo */
	private nextSection(): Section {
		const { shape } = this;
		const index = ++this.sectionIndex;
		const draw = (candidate: number, n: number) => random(this.seed, ROAD_SYSTEM, index, candidate, n);
		const mood = random(this.seed, ROAD_SYSTEM, Math.floor((this.rows * ROW_STEP) / MOOD_LENGTH), -1, 0);

		if (this.section.curvature !== 0 && draw(-1, 0) < 0.4) {
			const [short, long] = shape.straight;
			const range = [lerp([short[0], long[0]], mood), lerp([short[1], long[1]], mood)] as const;
			return { length: this.wholeRows(lerp(range, draw(-1, 1))), curvature: 0, ramp: 1 };
		}

		let best: Section | null = null;
		let bestCost = Infinity;
		for (let candidate = 0; candidate < CANDIDATES; candidate++) {
			const side = candidate % 2 === 0 ? 1 : -1;
			if (side * this.sameSide >= MAX_SAME_SIDE) continue;
			// até o limite do rumo para esse lado
			const room = MAX_HEADING - side * this.heading;
			if (room < shape.minAngle) continue;
			const radius = shape.minRadius + lerp(shape.extraRadius, mood) * draw(candidate, 0) * draw(candidate, 1);
			const angle = Math.min(room, lerp([shape.minAngle, lerp(shape.turnAngle, mood)], draw(candidate, 2)));
			// a curva inteira gira `curvatura × (comprimento − rampa)`; a curta não chega ao raio sorteado
			let ramp = lerp(shape.ramp, mood);
			let curvature = 1 / radius;
			if (angle * radius < ramp) {
				ramp = Math.max(shape.ramp[0], angle * radius);
				curvature = Math.min(curvature, angle / ramp);
			}
			const length = this.wholeRows(angle / curvature + ramp);
			curvature = (side * angle) / (length - ramp);
			const cost =
				this.climb(curvature, length) * 6 +
				0.25 * Math.abs(this.heading + side * angle) +
				(side * this.sameSide > 0 ? 0.5 : 0) +
				0.6 * draw(candidate, 3);
			if (cost < bestCost) {
				best = { length, curvature, ramp };
				bestCost = cost;
			}
		}
		// com o rumo dentro do limite, sempre cabe uma curva para um dos lados
		const chosen = best!;
		const side = Math.sign(chosen.curvature);
		this.sameSide = side * this.sameSide > 0 ? this.sameSide + side : side;
		return chosen;
	}

	private wholeRows(length: number): number {
		return Math.ceil(length / ROW_STEP) * ROW_STEP;
	}

	/** Inclinação média do relevo num arco à frente (m por m), do ponto atual até 300 m além da curva */
	private climb(curvature: number, length: number): number {
		const start = this.relief.height(this.x, this.z);
		let { x, z, heading } = this;
		let sum = 0;
		for (let i = 1; i <= 4; i++) {
			const step = i < 4 ? length / 3 : 300;
			if (i < 4) heading += 0.5 * curvature * step;
			x += cos(heading) * step;
			z += sin(heading) * step;
			if (i < 4) heading += 0.5 * curvature * step;
			sum += Math.abs(this.relief.height(x, z) - start);
		}
		return sum / 4 / (length + 300);
	}

	/** Segue a média do relevo à frente, com a inclinação e a mudança dela limitadas */
	private addKnot(): void {
		const last = this.knots.length - 1;
		const ahead = last + KNOT_LOOKAHEAD;
		this.traceRows((ahead + KNOT_SMOOTHING) * KNOT_ROWS + 1);
		let target = 0;
		for (let knot = ahead - KNOT_SMOOTHING; knot <= ahead + KNOT_SMOOTHING; knot++) {
			const at = 4 * knot * KNOT_ROWS;
			target += this.relief.height(this.axis[at], this.axis[at + 1]);
		}
		target /= 2 * KNOT_SMOOTHING + 1;
		const wanted = (target - this.knots[last]) / (KNOT_LOOKAHEAD * KNOT_STEP);
		const { minVerticalRadius, maxGrade } = this.shape;
		const change = KNOT_STEP / minVerticalRadius;
		const limited = Math.max(this.grade - change, Math.min(this.grade + change, wanted));
		this.grade = Math.max(-maxGrade, Math.min(maxGrade, limited));
		this.knots.push(this.knots[last] + this.grade * KNOT_STEP);
	}
}
