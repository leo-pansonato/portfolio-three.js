import { describe, expect, it } from "vitest";
import { VEHICLE_DEFINITIONS } from "../../src/data/vehicles";
import { STOCK_PARTS } from "../../src/data/vehicles/parts";
import {
	buyCar,
	canDrive,
	CAR_PRICES,
	carCost,
	drivableCar,
	resaleOf,
	sellCar,
} from "../../src/game/economy/dealership";
import { buildCar, PART_PRICES } from "../../src/game/economy/workshop";
import { addDistance, carOf, earn, EMPTY_PROGRESS, NEW_CAR, parseProgress } from "../../src/game/progress/progress";
import { openRecord } from "../../src/persistence/progressRecord";
import { withParts } from "../support/builds";

const M4 = "bmw_f82";
const G63 = "mercedes_g63";
const started = buyCar(EMPTY_PROGRESS, M4, 0);
const PRICE = CAR_PRICES[G63];

describe("garagem", () => {
	it("todo carro do catálogo tem preço", () => {
		expect(Object.keys(CAR_PRICES).sort()).toEqual(Object.keys(VEHICLE_DEFINITIONS).sort());
	});

	it("antes da escolha todos podem ser dirigidos; o primeiro é grátis e tranca os outros", () => {
		expect([M4, G63].map((id) => canDrive(EMPTY_PROGRESS, id))).toEqual([true, true]);
		expect(carCost(EMPTY_PROGRESS, G63)).toBe(0);
		expect(started).toEqual({ ...EMPTY_PROGRESS, garage: [M4] });
		expect(canDrive(started, G63)).toBe(false);
		expect(drivableCar(started, G63)).toBe(M4);
		expect(drivableCar(started, M4)).toBe(M4);
	});

	it("o segundo é cobrado uma vez só, e sem créditos nada muda", () => {
		expect(buyCar(started, G63, PRICE)).toBe(started);
		const rich = earn(started, CAR_PRICES[G63] + 50);
		const both = buyCar(rich, G63, PRICE);
		expect(both.garage).toEqual([M4, G63]);
		expect(both.credits).toBe(50);
		expect(buyCar(both, G63, PRICE)).toBe(both);
	});

	it("se o preço mostrado não vale mais, não compra", () => {
		// a garagem parecia vazia porque o progresso ainda não tinha sido lido
		const rich = earn(started, 2 * PRICE);
		expect(buyCar(rich, G63, 0)).toBe(rich);
	});

	it("vender devolve 60% do carro e das peças, e guarda só a distância", () => {
		let both = buyCar(earn(started, CAR_PRICES[G63] + PART_PRICES.tires[0]), G63, PRICE);
		both = addDistance(buildCar(both, G63, withParts({ ...STOCK_PARTS, tires: 1 })), G63, 900);
		expect(both.credits).toBe(0);
		const sold = sellCar(both, G63);
		expect(sold.credits).toBe(0.6 * (CAR_PRICES[G63] + PART_PRICES.tires[0]));
		expect(sold.garage).toEqual([M4]);
		expect(carOf(sold, G63)).toEqual({ ...NEW_CAR, distance: 900 });
		expect(sellCar(sold, G63)).toBe(sold);
		expect(parseProgress(JSON.parse(JSON.stringify(sold)))).toEqual(sold);
	});

	it("o primeiro carro não é vendido", () => {
		expect(resaleOf(started, M4)).toBeNull();
		expect(sellCar(started, M4)).toBe(started);
	});

	it("um carro que o jogo não conhece na garagem não deixa o jogador a pé", () => {
		expect(drivableCar({ ...EMPTY_PROGRESS, garage: ["outro"] }, M4)).toBe(M4);
		expect(drivableCar({ ...EMPTY_PROGRESS, garage: ["outro", G63] }, M4)).toBe(G63);
	});

	it("quem já jogava fica com os carros que dirigiu, e o mais rodado é o primeiro", () => {
		const cars = { [M4]: { ...NEW_CAR, distance: 10 }, [G63]: { ...NEW_CAR, distance: 900 } };
		const old = { version: 3, progress: { credits: 7, cars, runs: EMPTY_PROGRESS.runs } };
		expect(openRecord(old)).toMatchObject({ state: "bom", progress: { credits: 7, garage: [G63, M4], cars } });
	});
});
