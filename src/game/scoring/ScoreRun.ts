import { TRAFFIC_MODELS } from "../../data/traffic/trafficCars";
import type { TrafficCar } from "../traffic/TrafficFlow";
import type { RoadPlace } from "../../world/road/roadPlace";
import {
	classifyPass,
	COMBO_DECAY,
	COMBO_TIME,
	HEAVY_HIT,
	HIT_TIME,
	LIGHT_HITS,
	LIVES,
	MAX_COMBO,
	PASS_SPEED,
	PASSES,
	PassKind,
	REST_TIME,
	RUN_MODES,
	RunMode,
	SHOULDER_TIME,
	SLOW_TIME,
	speedMultiplier,
	THREADING,
} from "./rules";

/** Avanço num passo que só um reposicionamento explica (m) */
const JUMP = 10;
const NO_CARS: readonly TrafficCar[] = [];

/** O carro do jogador, para a pontuação */
export interface ScoreDriver extends RoadPlace {
	/** Ao longo da via (m/s) */
	speed: number;
	/** Metade da largura e do comprimento (m) */
	halfWidth: number;
	halfLength: number;
}

export type RunEnd = "vidas" | "tempo" | "ritmo" | "saida";

export interface RunResult {
	readonly mode: RunMode;
	readonly points: number;
	readonly passes: number;
	readonly bestCombo: number;
	/** Distância pontuada (m) */
	readonly distance: number;
	readonly end: RunEnd;
}

/**
 * Regras da corrida de pontos, em coordenadas da via e em passo fixo. Começa sozinha acima da velocidade mínima; cada
 * passagem perto de um carro aumenta o combo, e pontos = distância × combo × velocidade.
 */
export default class ScoreRun {
	mode: RunMode = "livre";
	/** Produto dos bônus de direção em uso */
	bonus = 1;

	active = false;
	points = 0;
	combo = 1;
	/** Tempo que resta ao combo (s) */
	comboTime = 0;
	speedMultiplier = 0;
	lives = LIVES;
	/** Batidas leves que ainda cabem nesta vida */
	lightHits = LIGHT_HITS;
	/** Tempo acumulado fora das faixas (s); no limite, a pontuação para até ele voltar a zero */
	shoulderTime = 0;
	suspended = false;
	/** Tempo que resta à corrida (s); null = sem limite */
	timeLeft: number | null = null;
	/** Última passagem, o que ela rendeu e quantas já houve */
	lastPass: PassKind | null = null;
	lastPassPoints = 0;
	passes = 0;

	private bestCombo = 1;
	private distance = 0;
	private slowTime = 0;
	private clock = 0;
	private endedAt = -Infinity;
	/** Ponto mais distante já alcançado: voltar atrás e refazer um trecho não pontua (m) */
	private farthest = 0;
	private lastAlong = 0;
	/** Menor espaço até cada carro enquanto está ao lado (m); Infinity = não está */
	private gaps = new Float32Array(0);
	private readonly sideTimes = { left: -Infinity, right: -Infinity };
	/** Choque em curso: tempo desde o começo e desde o último contato (s), velocidade perdida (m/s), se já custou vida */
	private hitAge = Infinity;
	private contactAge = Infinity;
	private hitLoss = 0;
	private hitWasHeavy = false;

	/** Multiplicador inteiro que vale agora */
	get multiplier(): number {
		return this.combo * this.speedMultiplier * this.bonus;
	}

	/**
	 * @param laneEdge do eixo à borda das faixas (m)
	 * @returns o resultado, se a corrida acabou neste passo
	 */
	step(
		dt: number,
		driver: Readonly<ScoreDriver>,
		laneEdge: number,
		cars: readonly TrafficCar[] = NO_CARS,
	): RunResult | null {
		if (Math.abs(driver.along - this.lastAlong) > JUMP) this.forgetCars();
		this.lastAlong = driver.along;
		this.speedMultiplier = speedMultiplier(driver.speed);
		const inLanes = Math.abs(driver.offset) <= laneEdge;
		this.clock += dt;
		if (!this.active) {
			if (this.clock - this.endedAt < REST_TIME || this.speedMultiplier === 0 || !inLanes) return null;
			this.begin(driver.along);
		}

		this.hitAge += dt;
		this.contactAge += dt;
		if (this.timeLeft !== null && (this.timeLeft -= dt) <= 0) return this.finish("tempo");
		this.slowTime = this.speedMultiplier === 0 ? this.slowTime + dt : 0;
		if (this.slowTime >= SLOW_TIME) return this.finish("ritmo");

		this.shoulderTime = Math.max(0, Math.min(SHOULDER_TIME, this.shoulderTime + (inLanes ? -dt : dt)));
		if (this.shoulderTime >= SHOULDER_TIME) this.suspended = true;
		else if (this.shoulderTime === 0) this.suspended = false;

		this.comboTime = Math.max(0, this.comboTime - dt);
		if (this.comboTime === 0) this.combo = Math.max(1, this.combo - COMBO_DECAY * dt);
		this.watchCars(driver, cars);

		const progress = Math.max(0, driver.along - this.farthest);
		this.farthest = Math.max(this.farthest, driver.along);
		if (!this.suspended && progress <= JUMP && this.speedMultiplier > 0) {
			this.points += progress * this.multiplier;
			this.distance += progress;
		}
		return null;
	}

	/**
	 * Choque com outro carro. Vários em sequência são uma batida só, que pode passar de leve a forte.
	 * @param speedLoss quanto ele mudou a velocidade do jogador (m/s)
	 * @returns o resultado, se era a última vida
	 */
	hit(speedLoss: number): RunResult | null {
		if (!this.active) return null;
		if (this.contactAge > HIT_TIME) {
			this.hitAge = this.hitLoss = 0;
			this.hitWasHeavy = false;
			this.lightHits--;
			this.combo = Math.max(1, this.combo / 2);
		}
		this.contactAge = 0;
		// empurrar o outro carro por muito tempo não vira batida forte
		if (this.hitAge <= HIT_TIME) this.hitLoss += speedLoss;
		if (this.hitWasHeavy || (this.hitLoss < HEAVY_HIT && this.lightHits > 0)) return null;
		this.hitWasHeavy = true;
		this.lives--;
		this.lightHits = LIGHT_HITS;
		this.breakCombo();
		return this.lives === 0 ? this.finish("vidas") : null;
	}

	breakCombo(): void {
		this.combo = 1;
		this.comboTime = 0;
	}

	/** Encerra a corrida em curso; os pontos ficam */
	finish(end: RunEnd): RunResult | null {
		if (!this.active) return null;
		this.active = false;
		this.endedAt = this.clock;
		const { mode, passes, bestCombo, distance } = this;
		return { mode, points: Math.floor(this.points), passes, bestCombo, distance, end };
	}

	private begin(along: number): void {
		this.active = true;
		this.points = this.passes = this.distance = this.slowTime = this.shoulderTime = 0;
		this.suspended = false;
		this.bestCombo = 1;
		this.breakCombo();
		this.lives = LIVES;
		this.lightHits = LIGHT_HITS;
		this.timeLeft = RUN_MODES[this.mode].time;
		this.lastPass = null;
		this.farthest = along;
		this.hitAge = this.contactAge = Infinity;
	}

	private forgetCars(): void {
		this.gaps.fill(Infinity);
	}

	/** Mede o espaço enquanto um carro está ao lado, e dá a passagem quando ele fica para trás */
	private watchCars(driver: Readonly<ScoreDriver>, cars: readonly TrafficCar[]): void {
		if (this.gaps.length !== cars.length) this.gaps = new Float32Array(cars.length).fill(Infinity);
		for (let i = 0; i < cars.length; i++) {
			const car = cars[i];
			const { size } = TRAFFIC_MODELS[car.model].definition.physics;
			const ahead = car.along - driver.along;
			const reach = driver.halfLength + size.x / 2;
			if (!car.active || car.loose || ahead > reach) {
				this.gaps[i] = Infinity;
				continue;
			}
			const side = car.offset - driver.offset;
			if (ahead >= -reach) {
				this.gaps[i] = Math.min(this.gaps[i], Math.abs(side) - driver.halfWidth - size.z / 2);
				continue;
			}
			const gap = this.gaps[i];
			this.gaps[i] = Infinity;
			if (gap === Infinity || driver.speed - car.speed < PASS_SPEED) continue;
			this.pass(gap, side);
		}
	}

	private pass(gap: number, side: number): void {
		let kind = classifyPass(gap);
		if (!kind || this.suspended || this.speedMultiplier === 0) return;
		const { left, right } = this.sideTimes;
		if (gap <= THREADING.gap) {
			const now = this.clock;
			if (now - (side > 0 ? left : right) <= THREADING.time) {
				kind = "entre";
				this.sideTimes.left = this.sideTimes.right = -Infinity;
			} else if (side > 0) this.sideTimes.right = now;
			else this.sideTimes.left = now;
		}
		const { combo, points } = PASSES[kind];
		this.combo = Math.min(MAX_COMBO, this.combo + combo);
		this.bestCombo = Math.max(this.bestCombo, this.combo);
		this.comboTime = COMBO_TIME;
		this.passes++;
		this.lastPass = kind;
		this.lastPassPoints = points * this.multiplier;
		this.points += this.lastPassPoints;
	}
}
