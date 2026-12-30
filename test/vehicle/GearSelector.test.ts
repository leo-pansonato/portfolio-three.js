import { describe, expect, it } from "vitest";
import { getVehicleDefinition } from "../../src/data/vehicles";
import GearSelector, { gearRatio, TransmissionMode } from "../../src/vehicle/GearSelector";
import { createVehicleState, REVERSE_GEAR } from "../../src/vehicle/VehicleState";

const DT = 1 / 60;
const { powertrain: CONFIG, physics } = getVehicleDefinition("bmw_f82")!;
const RADIUS = physics.wheelRadius;

/** Velocidade (m/s) com esta rotação na entrada do câmbio (rpm) */
const speedAt = (rpm: number, gear: number) => (rpm * Math.PI * RADIUS) / (30 * gearRatio(CONFIG, gear));

function setup(mode: TransmissionMode, gear = 1) {
	const state = createVehicleState();
	state.gear = gear;
	const gears = new GearSelector(CONFIG, RADIUS, state);
	gears.mode = mode;
	const run = (seconds: number, speed: number, wheels = speed) => {
		for (let i = 0; i < Math.round(seconds / DT); i++) gears.step(false, 1, speed, wheels, DT);
		return state.gear;
	};
	return { state, gears, run };
}

describe("semiautomático", () => {
	it("segura a marcha até o corte de giro; quem sobe é o motorista", () => {
		const { gears, run } = setup("manual", 2);
		const redline = speedAt(CONFIG.revLimitRpm, 2);
		expect(run(5, redline)).toBe(2);
		gears.request(1);
		expect(run(0.5, redline)).toBe(3);
	});

	it("pedidos durante uma troca entram em fila, um por vez", () => {
		const { state, gears, run } = setup("manual", 5);
		const speed = speedAt(CONFIG.upshiftRpm - 100, 3);
		gears.request(-1);
		gears.request(-1);
		expect(run(DT, speed)).toBe(4);
		expect(state.shiftTimeRemaining).toBe(CONFIG.shiftTime);
		expect(run(CONFIG.shiftTime + DT, speed)).toBe(3);
		expect(run(2, speed)).toBe(3);
		expect(gears.refusals).toBe(0);
	});

	it("recusa o que passaria do giro, afogaria o motor ou não existe, e esquece o resto da fila", () => {
		const { gears, run } = setup("manual", 4);
		const fast = speedAt(CONFIG.upshiftRpm + 100, 3);
		gears.request(-1);
		gears.request(-1);
		expect(run(1, fast)).toBe(4);
		expect(gears.refusals).toBe(1);
		// na 4ª há giro, mas na 5ª não haveria
		gears.request(1);
		expect(run(1, speedAt(CONFIG.idleRpm * 1.4, 5))).toBe(4);
		expect(gears.refusals).toBe(2);

		const top = setup("manual", CONFIG.gearRatios.length);
		top.gears.request(1);
		expect(top.run(1, speedAt(5000, CONFIG.gearRatios.length))).toBe(CONFIG.gearRatios.length);
		expect(top.gears.refusals).toBe(1);
	});

	it("reduz sozinho só para o motor não morrer; com as rodas patinando, vale o giro delas", () => {
		const { run } = setup("manual", 4);
		expect(run(1, speedAt(CONFIG.downshiftRpm - 500, 4))).toBe(4);
		expect(run(1, 2, speedAt(5000, 4))).toBe(4);
		expect(run(2, 0)).toBe(1);
	});

	it("subida com as rodas patinando não é desfeita quando elas voltam à velocidade do carro", () => {
		const { state, gears, run } = setup("manual");
		gears.request(1);
		run(DT, 2, speedAt(7000, 1));
		expect(state.gear).toBe(2);
		expect(run(0.8, 2)).toBe(2);
		expect(run(0.5, 2)).toBe(1);
	});

	it("não reduz com as rodas acima do giro, mesmo com o carro lento", () => {
		const { gears, run } = setup("manual", 3);
		gears.request(-1);
		expect(run(0.5, 5, speedAt(CONFIG.upshiftRpm + 100, 2))).toBe(3);
		expect(gears.refusals).toBe(1);
	});

	it("saindo de uma rodada na 1ª em alta velocidade, sobe para não arrastar as rodas", () => {
		const { run } = setup("manual");
		expect(run(1, 25)).toBe(2);
	});
});

describe("troca pedida no automático", () => {
	it("vale por alguns segundos, e depois a central volta a reduzir", () => {
		const { gears, run } = setup("automatic", 3);
		// giro em que a 3ª fica e a 4ª, sem o pedido, seria desfeita na hora
		const speed = speedAt(CONFIG.downshiftRpm + 100, 3);
		expect(run(1, speed)).toBe(3);
		gears.request(1);
		expect(run(5, speed)).toBe(4);
		expect(run(2, speed)).toBe(3);
	});

	it("no giro de troca, continua subindo sozinho", () => {
		const { gears, run } = setup("automatic", 4);
		gears.request(-1);
		expect(run(0.5, speedAt(CONFIG.upshiftRpm - 200, 3))).toBe(3);
		expect(run(0.5, speedAt(CONFIG.upshiftRpm, 3))).toBe(4);
	});
});

it("pedido em ré é esquecido, não guardado para a saída", () => {
	const { state, gears } = setup("manual");
	gears.step(true, 1, -3, -3, DT);
	expect(state.gear).toBe(REVERSE_GEAR);
	gears.request(1);
	gears.step(true, 1, -3, -3, DT);
	for (let i = 0; i < 60; i++) gears.step(false, 1, 10, 10, DT);
	expect(state.gear).toBe(1);
	expect(gears.refusals).toBe(0);
});
