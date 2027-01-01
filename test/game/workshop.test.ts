import { beforeAll, describe, expect, it } from "vitest";
import { getVehicleDefinition } from "../../src/data/vehicles";
import { PART_KINDS, STOCK_PARTS, uniformParts, VehicleParts } from "../../src/data/vehicles/parts";
import { buildCar, costOf, PART_PRICES } from "../../src/game/economy/workshop";
import type { VehicleFigures } from "../../src/game/garage/figures";
import FiguresCache from "../../src/game/garage/FiguresCache";
import { carOf, earn, EMPTY_PROGRESS, NEW_CAR, parseProgress } from "../../src/game/progress/progress";
import RapierPhysicsWorld from "../../src/physics/RapierPhysicsWorld";

const M4 = "bmw_f82";
const TIRES: VehicleParts = { ...STOCK_PARTS, tires: 1 };
const rich = earn(EMPTY_PROGRESS, 10_000);

describe("oficina", () => {
	it("compra o que falta, instala e cobra uma vez só", () => {
		const once = buildCar(rich, M4, { ...TIRES, brakes: 1 });
		expect(once.credits).toBe(10_000 - PART_PRICES.tires[0] - PART_PRICES.brakes[0]);
		expect(once.cars[M4]).toEqual({
			...NEW_CAR,
			owned: { tires: [1], brakes: [1] },
			installed: { ...TIRES, brakes: 1 },
		});
		expect(buildCar(once, M4, { ...TIRES, brakes: 1 }).credits).toBe(once.credits);
		expect(rich.cars).toEqual({});
	});

	it("tirar e pôr de volta uma peça comprada é grátis, mas só naquele carro", () => {
		const bought = buildCar(rich, M4, TIRES);
		const removed = buildCar(bought, M4, STOCK_PARTS);
		expect(removed.credits).toBe(bought.credits);
		expect(carOf(removed, M4).installed).toEqual(STOCK_PARTS);
		expect(costOf(carOf(removed, M4), TIRES)).toBe(0);
		expect(costOf(carOf(removed, "mercedes_g63"), TIRES)).toBe(PART_PRICES.tires[0]);
	});

	it("sem créditos para tudo, não compra nada", () => {
		expect(buildCar(rich, M4, uniformParts(3))).toBe(rich);
		expect(buildCar(EMPTY_PROGRESS, M4, TIRES)).toBe(EMPTY_PROGRESS);
	});

	it("todo nível custa mais que o anterior", () => {
		for (const kind of PART_KINDS) {
			const [street, sport, race] = PART_PRICES[kind];
			expect(street).toBeGreaterThan(0);
			expect(sport).toBeGreaterThan(street);
			expect(race).toBeGreaterThan(sport);
		}
	});

	it("o progresso com peças volta igual do arquivo; peça instalada sem ter sido comprada é dano", () => {
		const progress = buildCar(buildCar(rich, M4, { ...STOCK_PARTS, tires: 2 }), M4, TIRES);
		expect(carOf(progress, M4).owned.tires).toEqual([1, 2]);
		expect(parseProgress(JSON.parse(JSON.stringify(progress)))).toEqual(progress);
		const odd = (car: object) => parseProgress({ ...progress, cars: { [M4]: { ...NEW_CAR, ...car } } });
		expect(odd({ installed: TIRES })).toBeNull();
		expect(odd({ owned: { tires: [4] } })).toBeNull();
		expect(odd({ installed: { tires: 0 } })).toBeNull();
	});
});

describe.each([M4, "mercedes_g63"])("números da oficina (%s)", (id) => {
	const cache = new FiguresCache(
		() => RapierPhysicsWorld.create(null),
		() => Promise.resolve(),
	);
	const figures = (parts: VehicleParts) => cache.get(id, getVehicleDefinition(id)!, parts);
	let stock: VehicleFigures;
	beforeAll(async () => {
		stock = await figures(STOCK_PARTS);
	});

	it("o carro de fábrica anda como o real", () => {
		expect(stock.launch).toBeGreaterThan(3.9);
		expect(stock.launch).toBeLessThan(4.7);
		expect(stock.braking).toBeGreaterThan(30);
		expect(stock.braking).toBeLessThan(39);
		expect(stock.cornering).toBeGreaterThan(0.7);
	});

	it("com tudo de corrida, todos os números melhoram", async () => {
		const race = await figures(uniformParts(3));
		for (const name of ["power", "cornering", "brakeHeat"] as const)
			expect(race[name]).toBeGreaterThan(stock[name]);
		for (const name of ["mass", "launch", "overtake", "braking", "roll"] as const)
			expect(race[name]).toBeLessThan(stock[name]);
	});

	it("a mesma montagem dá os mesmos números, sem medir de novo", async () => {
		expect(figures({ ...STOCK_PARTS })).toBe(figures(STOCK_PARTS));
		const other = new FiguresCache(
			() => RapierPhysicsWorld.create(null),
			() => Promise.resolve(),
		);
		expect(await other.get(id, getVehicleDefinition(id)!, STOCK_PARTS)).toEqual(stock);
	});
});
