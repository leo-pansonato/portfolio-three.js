import { describe, expect, it } from "vitest";
import { VEHICLE_DEFINITIONS } from "../../src/data/vehicles";
import { PART_KINDS, PART_LEVELS, STOCK_PARTS, uniformParts, VehicleParts } from "../../src/data/vehicles/parts";
import { VehicleDefinition } from "../../src/data/vehicles/types";
import { TUNING_KINDS, TUNING_RANGES } from "../../src/data/vehicles/tuning";
import { buildVehicle } from "../../src/game/garage/buildVehicle";
import { restHeight } from "../../src/render/garage/ParkedCars";
import { withParts, withTuning } from "../support/builds";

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
		expect(buildVehicle(stock, withParts(STOCK_PARTS))).toBe(stock);
	});

	it("montar não muda o catálogo, e o carro montado não pode ser alterado", () => {
		const before = structuredClone(stock);
		const built = buildVehicle(stock, withParts(uniformParts(3)));
		expect(stock).toEqual(before);
		expect(() => (built.powertrain.torqueCurve[0].torque = 0)).toThrow();
	});

	it("qualquer peça dá um carro coerente", () => {
		for (const parts of BUILDS) {
			const built = buildVehicle(stock, withParts(parts));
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
			const change =
				restingHeight(buildVehicle(stock, withParts({ ...STOCK_PARTS, [kind]: 3 }))) - restingHeight(stock);
			expect(change, kind).toBeCloseTo(kind === "suspension" ? -0.03 : 0, 9);
		}
	});

	it("o peso do motor vai para a frente", () => {
		const built = buildVehicle(stock, withParts({ ...STOCK_PARTS, engine: 3 }));
		expect(built.physics.mass).toBeGreaterThan(stock.physics.mass);
		expect(built.physics.centerOfMass.x).toBeGreaterThan(stock.physics.centerOfMass.x);
	});

	it("cada ajuste muda só o que promete", () => {
		const change = (tuning: Parameters<typeof withTuning>[0]) => {
			const before = new Map(numbers(buildVehicle(stock, withTuning({}))));
			const after = numbers(buildVehicle(stock, withTuning(tuning)));
			return after.filter(([path, value]) => Math.abs(value - before.get(path)!) > 1e-9).map(([path]) => path);
		};
		const suspension = ".suspension.axles";
		expect(change({ finalDrive: 10 })).toEqual([".powertrain.finalDriveRatio"]);
		expect(change({ gear2: -5 })).toEqual([".powertrain.gearRatios.1"]);
		expect(change({ frontHeight: -10 })).toEqual([`${suspension}.front.drop`]);
		expect(change({ rearSpring: 10 })).toEqual([`${suspension}.rear.spring`, `${suspension}.rear.drop`]);
		expect(change({ frontBump: 10 })).toEqual([`${suspension}.front.compression`]);
		expect(change({ rearRebound: 10 })).toEqual([`${suspension}.rear.rebound`]);
		expect(change({ frontBar: 20 })).toEqual([".suspension.antiRollStiffness.front"]);
		expect(change({ rearBar: -20 })).toEqual([".suspension.antiRollStiffness.rear"]);
		expect(change({ caster: 10 })).toEqual([".alignment.current.caster"]);
		const brakes = [".configs.brakeTorque.front", ".configs.brakeTorque.rear"];
		expect(change({ brakeBalance: 5 })).toEqual(brakes);
		expect(change({ brakeForce: -10 })).toEqual(brakes);
		const air = ["dragCoefficient", "downforceArea", "downforceFront"].map((name) => `.aerodynamics.${name}`);
		expect(change({ rearAero: 20 })).toEqual(air);
	});

	it("ajuste sem a peça que o permite fica guardado e não muda nada", () => {
		const tuning = Object.fromEntries(TUNING_KINDS.map((kind) => [kind, TUNING_RANGES[kind][1]]));
		const built = buildVehicle(stock, withTuning(tuning, STOCK_PARTS));
		const plain = new Map(numbers(stock));
		const changed = numbers(built).filter(([path, value]) => Math.abs(value - plain.get(path)!) > 1e-9);
		// só a pressão dos pneus é livre
		const expected = /^\.tire\.|rollingResistanceTorque$/;
		expect(changed.filter(([path]) => !expected.test(path))).toEqual([]);
		expect(changed.length).toBeGreaterThan(0);
	});

	it("nos extremos, as marchas seguem em ordem, o bloqueio fica entre 0 e 1 e a suspensão tem curso", () => {
		for (const side of [0, 1]) {
			const tuning = Object.fromEntries(
				TUNING_KINDS.map((kind, i) => [kind, TUNING_RANGES[kind][kind.startsWith("gear") ? i % 2 : side]]),
			);
			const { suspension, powertrain, configs } = buildVehicle(stock, withTuning(tuning));
			for (const { spring, drop } of Object.values(suspension.axles)) {
				const rest = (stock.physics.mass * G) / (4 * suspension.springRate * spring);
				expect(suspension.maxCompression - drop - rest).toBeGreaterThan(0.025);
			}
			expect(powertrain.gearRatios).toEqual([...powertrain.gearRatios].sort((a, b) => b - a));
			for (const { powerLocking, coastLocking, torqueSplit } of Object.values(powertrain.differentials))
				for (const value of [powerLocking, coastLocking, torqueSplit]) {
					expect(value).toBeGreaterThanOrEqual(0);
					expect(value).toBeLessThanOrEqual(1);
				}
			expect(configs.brakeTorque.rear).toBeGreaterThan(0);
		}
	});

	it("molas de outra dureza não mudam a altura", () => {
		const height = (tuning: Parameters<typeof withTuning>[0]) =>
			restHeight(buildVehicle(stock, withTuning(tuning)));
		expect(height({ frontSpring: 30, rearSpring: -30 })).toBeCloseTo(height({}), 9);
		expect(height({ frontHeight: -20, rearHeight: -20 })).toBeCloseTo(height({}) - 0.02, 9);
	});
});
