import { describe, expect, it } from "vitest";
import { TRAFFIC_MODELS } from "../../src/data/traffic/trafficCars";
import ScoreRun, { RunResult, ScoreDriver } from "../../src/game/scoring/ScoreRun";
import { creditsFor, LIGHT_HITS, LIVES, RunMode, speedMultiplier } from "../../src/game/scoring/rules";
import type { TrafficCar } from "../../src/game/traffic/TrafficFlow";

const DT = 1 / 60;
const KMH = 1 / 3.6;
const LANE_EDGE = 7.5;
const HALF_WIDTH = 0.95;

function parkedCar(along: number, offset: number, speed = 25): TrafficCar {
	const base = { active: true, loose: false, model: 0, color: 0, lane: 0, drift: 0, cruise: speed };
	return { ...base, along, offset, speed, braking: false, wait: 0 };
}

/** Deslocamento de um carro que deixa `gap` metros livres ao lado do jogador, que anda no eixo */
function beside(gap: number): number {
	return gap + HALF_WIDTH + TRAFFIC_MODELS[0].definition.physics.size.z / 2;
}

class Drive {
	readonly run = new ScoreRun();
	readonly driver: ScoreDriver = { along: 100, offset: 0, speed: 0, halfWidth: HALF_WIDTH, halfLength: 2.3 };

	constructor(
		speed: number,
		readonly cars: TrafficCar[] = [],
		mode: RunMode = "livre",
	) {
		this.driver.speed = speed;
		this.run.mode = mode;
	}

	go(time: number): RunResult | null {
		for (let step = 0; step < Math.round(time / DT); step++) {
			this.driver.along += this.driver.speed * DT;
			for (const car of this.cars) car.along += car.speed * DT;
			const result = this.run.step(DT, this.driver, LANE_EDGE, this.cars);
			if (result) return result;
		}
		return null;
	}
}

describe("multiplicador de velocidade", () => {
	it("nada abaixo de 120 km/h, 1 em 120 e 10 a partir de 300", () => {
		expect(speedMultiplier(119 * KMH)).toBe(0);
		expect(speedMultiplier(120 * KMH + 1e-9)).toBeCloseTo(1, 5);
		expect(speedMultiplier(210 * KMH)).toBeCloseTo(5.5, 5);
		expect(speedMultiplier(340 * KMH)).toBe(10);
	});
});

describe("corrida de pontos", () => {
	it("começa sozinha ao passar de 120 km/h e soma distância × velocidade", () => {
		const drive = new Drive(115 * KMH);
		drive.go(2);
		expect(drive.run.active).toBe(false);
		drive.driver.speed = 210 * KMH;
		drive.go(10);
		expect(drive.run.active).toBe(true);
		expect(drive.run.points / (210 * KMH * 10 * 5.5)).toBeCloseTo(1, 1);
	});

	it.each([
		[2, "limpo", 1.1],
		[0.9, "perto", 1.25],
		[0.3, "raspando", 1.5],
	])("passar a %s m de um carro vale %s", (gap, kind, combo) => {
		const drive = new Drive(50, [parkedCar(150, beside(gap))]);
		drive.go(3);
		expect(drive.run.lastPass).toBe(kind);
		expect(drive.run.combo).toBeCloseTo(combo, 5);
		expect(drive.run.passes).toBe(1);
	});

	it("não vale passar a duas faixas, devagar demais em relação ao carro, nem ser ultrapassado", () => {
		const far = new Drive(50, [parkedCar(150, 7.5)]);
		const slow = new Drive(28, [parkedCar(108, beside(0.3))]);
		const overtaken = new Drive(28, [parkedCar(80, beside(0.3), 45)]);
		for (const drive of [far, slow, overtaken]) {
			drive.go(8);
			expect(drive.run.passes).toBe(0);
		}
	});

	it("passar entre dois carros soma mais que as duas passagens separadas", () => {
		const drive = new Drive(50, [parkedCar(150, beside(0.9)), parkedCar(152, -beside(0.9))]);
		drive.go(3);
		expect(drive.run.lastPass).toBe("entre");
		expect(drive.run.combo).toBeCloseTo(2.25, 5);
	});

	it("o combo dura 6 s e depois cai aos poucos", () => {
		const drive = new Drive(50, [parkedCar(150, beside(0.3)), parkedCar(155, beside(0.3), 25)]);
		drive.go(4);
		expect(drive.run.combo).toBeCloseTo(2, 5);
		drive.go(4.7);
		const falling = drive.run.combo;
		expect(falling).toBeLessThan(2);
		drive.go(2);
		expect(drive.run.combo).toBe(1);
	});

	it("três segundos no acostamento param a pontuação até o carro voltar pelo mesmo tempo", () => {
		const drive = new Drive(50);
		drive.go(1);
		drive.driver.offset = 9;
		drive.go(3.1);
		const { points } = drive.run;
		drive.go(1);
		expect(drive.run.suspended).toBe(true);
		expect(drive.run.points).toBe(points);
		drive.driver.offset = 0;
		drive.go(2.9);
		expect(drive.run.points).toBe(points);
		drive.go(1);
		expect(drive.run.points).toBeGreaterThan(points);
	});

	it("voltar e refazer um trecho não pontua de novo", () => {
		const drive = new Drive(50);
		drive.go(4);
		const { points } = drive.run;
		drive.driver.along -= 150;
		drive.go(2.9);
		expect(drive.run.points).toBe(points);
	});

	it("quatro batidas leves custam uma vida; contatos seguidos são uma só", () => {
		const drive = new Drive(50);
		drive.go(1);
		for (let i = 0; i < 90; i++) {
			drive.run.hit(0.02);
			drive.go(DT);
		}
		expect(drive.run.lightHits).toBe(LIGHT_HITS - 1);
		for (let i = 0; i < LIGHT_HITS - 1; i++) {
			drive.go(1);
			drive.run.hit(1);
		}
		expect([drive.run.lives, drive.run.lightHits]).toEqual([LIVES - 1, LIGHT_HITS]);
	});

	it("batida forte custa uma vida e o combo; na última, a corrida acaba e os pontos ficam", () => {
		const drive = new Drive(50, [parkedCar(150, beside(0.3))]);
		drive.go(3);
		// a força chega em mais de um passo
		expect(drive.run.hit(2.5)).toBeNull();
		expect(drive.run.lives).toBe(LIVES);
		drive.run.hit(2.5);
		expect([drive.run.lives, drive.run.combo]).toEqual([LIVES - 1, 1]);
		drive.go(1);
		drive.run.hit(9);
		drive.go(1);
		const result = drive.run.hit(9)!;
		expect(result.end).toBe("vidas");
		expect(result.points).toBe(Math.floor(drive.run.points));
		drive.go(3);
		expect(drive.run.active).toBe(false);
	});

	it("acaba no tempo do modo, ou depois de 8 s devagar", () => {
		const sprint = new Drive(50, [], "sprint");
		expect(sprint.go(179.9)).toBeNull();
		expect(sprint.go(1)?.end).toBe("tempo");
		const lazy = new Drive(50);
		lazy.go(2);
		lazy.driver.speed = 15;
		expect(lazy.go(7.9)).toBeNull();
		expect(lazy.go(1)?.end).toBe("ritmo");
	});

	it("um crédito a cada mil pontos inteiros", () => {
		expect([creditsFor(999), creditsFor(1000), creditsFor(95_999)]).toEqual([0, 1, 95]);
	});
});
