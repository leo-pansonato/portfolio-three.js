import { describe, expect, it } from "vitest";
import { VEHICLE_DEFINITIONS } from "../../src/data/vehicles";
import {
	parseParts,
	PART_KINDS,
	PART_LEVELS,
	STOCK_PARTS,
	uniformParts,
	VehicleParts,
} from "../../src/data/vehicles/parts";
import { VehicleDefinition } from "../../src/data/vehicles/types";
import { buildVehicle } from "../../src/game/garage/buildVehicle";

const G = 9.80665;

/** Compressão da mola com o carro parado (m) */
function sag({ physics, suspension }: VehicleDefinition): number {
	return (physics.mass * G) / (4 * suspension.springRate);
}

/** Altura do chassi sobre o centro das rodas, em repouso (m) */
function restingHeight(definition: VehicleDefinition): number {
	return definition.physics.suspensionRestLength - sag(definition);
}

/** Todos os números de um objeto, com o caminho de cada um */
function numbers(value: unknown, path = ""): [string, number][] {
	if (typeof value === "number") return [[path, value]];
	if (typeof value !== "object" || value === null) return [];
	return Object.entries(value).flatMap(([name, child]) => numbers(child, `${path}.${name}`));
}

const UPGRADES = PART_LEVELS.slice(1);
const BUILDS: VehicleParts[] = [
	...PART_KINDS.flatMap((kind) => UPGRADES.map((level) => ({ ...STOCK_PARTS, [kind]: level }))),
	...UPGRADES.map(uniformParts),
];

describe.each(Object.entries(VEHICLE_DEFINITIONS))("carro montado (%s)", (_id, stock) => {
	it("sem peças, é o próprio carro do catálogo", () => {
		expect(buildVehicle(stock, STOCK_PARTS)).toBe(stock);
	});

	it("montar não muda o catálogo, e o carro montado não pode ser alterado", () => {
		const before = structuredClone(stock);
		const built = buildVehicle(stock, uniformParts(3));
		expect(stock).toEqual(before);
		expect(() => (built.powertrain.torqueCurve[0].torque = 0)).toThrow();
	});

	it("qualquer peça dá um carro coerente", () => {
		for (const parts of BUILDS) {
			const built = buildVehicle(stock, parts);
			const label = JSON.stringify(parts);
			expect(built, label).not.toEqual(stock);
			for (const [path, value] of numbers(built)) expect(Number.isFinite(value), `${label} ${path}`).toBe(true);
			const { torqueCurve, clutch, upshiftRpm, downshiftRpm, revLimitRpm, idleRpm, efficiency } =
				built.powertrain;
			const rpms = torqueCurve.map((point) => point.rpm);
			expect(rpms, label).toEqual([...rpms].sort((a, b) => a - b));
			expect(clutch.maxTorque, label).toBeGreaterThan(Math.max(...torqueCurve.map((point) => point.torque)));
			expect(idleRpm < downshiftRpm && downshiftRpm < upshiftRpm && upshiftRpm < revLimitRpm, label).toBe(true);
			expect(efficiency, label).toBeLessThan(1);
			// curso que sobra do repouso até o fim
			expect(built.suspension.maxCompression - sag(built), label).toBeGreaterThan(0.05);
		}
	});

	it("só a suspensão rebaixa o carro; peso e motor não mudam a altura", () => {
		for (const kind of PART_KINDS) {
			const change = restingHeight(buildVehicle(stock, { ...STOCK_PARTS, [kind]: 3 })) - restingHeight(stock);
			expect(change, kind).toBeCloseTo(kind === "suspension" ? -0.03 : 0, 9);
		}
	});

	it("o peso do motor vai para a frente", () => {
		const built = buildVehicle(stock, { ...STOCK_PARTS, engine: 3 });
		expect(built.physics.mass).toBeGreaterThan(stock.physics.mass);
		expect(built.physics.centerOfMass.x).toBeGreaterThan(stock.physics.centerOfMass.x);
	});
});

describe("peças guardadas", () => {
	it("mantém o que é válido e volta ao de fábrica no resto", () => {
		const saved = { tires: 2, engine: 4, brakes: "3", weight: 1.5, inventada: 3 };
		expect(parseParts(saved)).toEqual({ ...STOCK_PARTS, tires: 2 });
		for (const broken of [null, undefined, 7, "pista", []]) expect(parseParts(broken)).toEqual(STOCK_PARTS);
	});

	it("sobrevive à ida e volta em JSON", () => {
		const parts: VehicleParts = { ...STOCK_PARTS, engine: 3, tires: 1 };
		expect(parseParts(JSON.parse(JSON.stringify(parts)))).toEqual(parts);
	});
});
