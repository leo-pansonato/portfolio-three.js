import { beforeAll, describe, expect, it } from "vitest";
import { getVehicleDefinition } from "../../src/data/vehicles";
import { STOCK_BUILD } from "../../src/data/vehicles/build";
import { PART_KINDS, STOCK_PARTS, uniformParts, VehicleParts } from "../../src/data/vehicles/parts";
import { buildCar, costOf, PART_PRICES, selectSetup } from "../../src/game/economy/workshop";
import type { VehicleFigures } from "../../src/game/garage/figures";
import FiguresCache from "../../src/game/garage/FiguresCache";
import {
	classOf,
	nextClass,
	performanceIndex,
	REFERENCE_INDEX,
	REFERENCE_LAP,
} from "../../src/game/garage/performance";
import { buildOf, carOf, earn, EMPTY_PROGRESS, NEW_CAR, parseProgress } from "../../src/game/progress/progress";
import RapierPhysicsWorld from "../../src/physics/RapierPhysicsWorld";
import { withParts, withTuning } from "../support/builds";

const M4 = "bmw_f82";
const TIRES: VehicleParts = { ...STOCK_PARTS, tires: 1 };
const rich = earn({ ...EMPTY_PROGRESS, garage: [M4] }, 10_000);

describe("oficina", () => {
	it("compra o que falta, instala e cobra uma vez só", () => {
		const once = buildCar(rich, M4, withParts({ ...TIRES, brakes: 1 }));
		expect(once.credits).toBe(10_000 - PART_PRICES.tires[0] - PART_PRICES.brakes[0]);
		expect(once.cars[M4]).toEqual({
			...NEW_CAR,
			owned: { tires: [1], brakes: [1] },
			installed: { ...TIRES, brakes: 1 },
		});
		expect(buildCar(once, M4, withParts({ ...TIRES, brakes: 1 })).credits).toBe(once.credits);
		expect(rich.cars).toEqual({});
	});

	it("tirar e pôr de volta uma peça comprada é grátis, mas só naquele carro", () => {
		const bought = buildCar(rich, M4, withParts(TIRES));
		const removed = buildCar(bought, M4, withParts(STOCK_PARTS));
		expect(removed.credits).toBe(bought.credits);
		expect(carOf(removed, M4).installed).toEqual(STOCK_PARTS);
		expect(costOf(carOf(removed, M4), TIRES)).toBe(0);
		expect(costOf(carOf(removed, "mercedes_g63"), TIRES)).toBe(PART_PRICES.tires[0]);
	});

	it("sem créditos para tudo, não compra nada", () => {
		expect(buildCar(rich, M4, withParts(uniformParts(3)))).toBe(rich);
		expect(buildCar(earn(rich, -9_999), M4, withParts(TIRES)).credits).toBe(1);
	});

	it("não monta um carro que não é do jogador", () => {
		expect(buildCar(rich, "mercedes_g63", withParts(TIRES))).toBe(rich);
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
		const progress = buildCar(buildCar(rich, M4, withParts({ ...STOCK_PARTS, tires: 2 })), M4, withParts(TIRES));
		expect(carOf(progress, M4).owned.tires).toEqual([1, 2]);
		expect(parseProgress(JSON.parse(JSON.stringify(progress)))).toEqual(progress);
		const odd = (car: object) => parseProgress({ ...progress, cars: { [M4]: { ...NEW_CAR, ...car } } });
		expect(odd({ installed: TIRES })).toBeNull();
		expect(odd({ owned: { tires: [4] } })).toBeNull();
		expect(odd({ installed: { tires: 0 } })).toBeNull();
	});
});

describe("ajustes", () => {
	const low = withTuning({ frontHeight: -15, finalDrive: 8 }, STOCK_PARTS);

	it("são grátis, e cada um dos três lugares guarda o seu", () => {
		const first = buildCar(rich, M4, low);
		expect(first.credits).toBe(rich.credits);
		const second = selectSetup(first, M4, 1);
		expect(buildOf(carOf(second, M4))).toEqual(STOCK_BUILD);
		const back = selectSetup(buildCar(second, M4, withTuning({ rearBar: 30 }, STOCK_PARTS)), M4, 0);
		expect(buildOf(carOf(back, M4))).toEqual(low);
		expect(carOf(back, M4).setups[1].rearBar).toBe(30);
		expect(selectSetup(back, M4, 3)).toBe(back);
		expect(parseProgress(JSON.parse(JSON.stringify(back)))).toEqual(back);
	});

	it("um valor estranho guardado volta ao original, sem condenar o progresso", () => {
		const setups = [{ frontHeight: 500, frontBar: 1.5, rearBar: 20 }, null];
		const read = parseProgress({ ...rich, cars: { [M4]: { ...NEW_CAR, setups, setup: 9 } } })!;
		expect(buildOf(carOf(read, M4))).toEqual(withTuning({ rearBar: 20 }, STOCK_PARTS));
		expect(carOf(read, M4).setups).toHaveLength(3);
	});
});

describe("classes", () => {
	it("o índice sobe quando a volta cai, e os limites pertencem à classe de baixo", () => {
		expect(performanceIndex(REFERENCE_LAP)).toBe(REFERENCE_INDEX);
		expect(performanceIndex(REFERENCE_LAP - 1)).toBeGreaterThan(performanceIndex(REFERENCE_LAP));
		const names = [100, 400, 401, 500, 600, 700, 701, 800, 900, 901, 998].map(classOf);
		expect(names).toEqual(["D", "D", "C", "C", "B", "A", "S1", "S1", "S2", "R", "R"]);
	});

	it("a escala termina em 100 e 998, e diz quanto falta para a classe seguinte", () => {
		expect([performanceIndex(20), performanceIndex(500)]).toEqual([998, 100]);
		expect(nextClass(560)).toEqual({ name: "A", missing: 41 });
		expect(nextClass(600)).toEqual({ name: "A", missing: 1 });
		expect(nextClass(950)).toBeNull();
	});
});

describe.each([M4, "mercedes_g63"])("números da oficina (%s)", (id) => {
	const cache = new FiguresCache(
		() => RapierPhysicsWorld.create(null),
		() => Promise.resolve(),
	);
	const figures = (parts: VehicleParts) => cache.get(id, getVehicleDefinition(id)!, withParts(parts));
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
		for (const name of ["mass", "launch", "overtake", "braking", "roll", "lap"] as const)
			expect(race[name]).toBeLessThan(stock[name]);
	});

	it("cada conjunto de peças sobe uma classe", async () => {
		const laps = [stock, ...(await Promise.all(([1, 2, 3] as const).map((level) => figures(uniformParts(level)))))];
		const indexes = laps.map(({ lap }) => performanceIndex(lap));
		expect(indexes.map(classOf)).toEqual(id === M4 ? ["B", "A", "S1", "S2"] : ["D", "C", "B", "A"]);
		// a física mudou: refaça REFERENCE_LAP e confira os limites das classes
		if (id === M4) expect(indexes[0]).toBe(REFERENCE_INDEX);
	});

	it("a mesma montagem dá os mesmos números, sem medir de novo", async () => {
		expect(figures({ ...STOCK_PARTS })).toBe(figures(STOCK_PARTS));
		const other = new FiguresCache(
			() => RapierPhysicsWorld.create(null),
			() => Promise.resolve(),
		);
		expect(await other.get(id, getVehicleDefinition(id)!, withParts(STOCK_PARTS))).toEqual(stock);
	});
});
