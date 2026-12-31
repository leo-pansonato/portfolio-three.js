import { describe, expect, it } from "vitest";
import { SURFACES } from "../../src/data/surfaces";
import { getVehicleDefinition } from "../../src/data/vehicles";
import { PartKind, STOCK_PARTS, uniformParts, VehicleParts } from "../../src/data/vehicles/parts";
import { buildVehicle } from "../../src/game/garage/buildVehicle";
import { restScenario, skidpadScenario, tilt } from "../support/scenarios";
import { idleInput } from "../support/sim";
import { SplitSurface } from "../support/surface";
import { createVehicleRig, VehicleRig } from "../support/vehicleRig";

const DT = 1 / 60;

describe.each(["bmw_f82", "mercedes_g63"])("efeito das peças ao dirigir (%s)", (id) => {
	async function measure<T>(parts: VehicleParts, test: (rig: VehicleRig) => T, sand = false): Promise<T> {
		const surface = sand ? new SplitSurface(SURFACES.compactSand, SURFACES.compactSand) : undefined;
		const rig = await createVehicleRig(buildVehicle(getVehicleDefinition(id)!, parts), DT, 20_000, surface);
		rig.steps(120);
		const result = test(rig);
		rig.dispose();
		return result;
	}

	/** Valor com a peça no nível Pista ÷ valor de fábrica */
	async function ratio(kind: PartKind, test: (rig: VehicleRig) => number, sand = false): Promise<number> {
		return (await measure({ ...STOCK_PARTS, [kind]: 3 }, test, sand)) / (await measure(STOCK_PARTS, test, sand));
	}

	/** Segundos a fundo até `kmh` */
	function accelerate(rig: VehicleRig, kmh: number): number {
		Object.assign(rig.input, idleInput(), { throttle: true });
		let steps = 0;
		for (; steps < 2400 && rig.physics.forwardSpeed() < kmh / 3.6; steps++) rig.steps(1);
		return steps * DT;
	}

	/** Metros até quase parar */
	function brake(rig: VehicleRig): number {
		Object.assign(rig.input, idleInput(), { brake: true });
		let distance = 0;
		for (let i = 0; i < 1800 && rig.physics.forwardSpeed() > 1; i++) {
			rig.steps(1);
			distance += rig.physics.forwardSpeed() * DT;
		}
		return distance;
	}

	const brakeFrom = (kmh: number) => (rig: VehicleRig) => {
		accelerate(rig, kmh);
		return brake(rig);
	};
	const rolling = (rig: VehicleRig) => {
		accelerate(rig, 80);
		return accelerate(rig, 160);
	};

	it("pneus: param antes no asfalto e depois na areia", async () => {
		expect(await ratio("tires", brakeFrom(100))).toBeLessThan(0.92);
		expect(await ratio("tires", brakeFrom(60), true)).toBeGreaterThan(1.1);
	});

	it.each<[PartKind, number]>([
		["engine", 0.8],
		["weight", 0.92],
		["transmission", 0.96],
	])("%s: retoma de 80 a 160 km/h mais rápido", async (kind, limit) => {
		expect(await ratio(kind, rolling)).toBeLessThan(limit);
	});

	it("aerodinâmica: a pressão encurta a freada de 200 km/h, e o arrasto não a faz sozinho", async () => {
		expect(await ratio("aerodynamics", brakeFrom(200))).toBeLessThan(0.95);
		const load = (rig: VehicleRig) => {
			accelerate(rig, 180);
			return rig.physics.suspension.wheels.reduce((sum, wheel) => sum + wheel.force, 0);
		};
		expect(await ratio("aerodynamics", load)).toBeGreaterThan(1.08);
	});

	it("suspensão: inclina menos na curva", async () => {
		const roll = (rig: VehicleRig) => {
			accelerate(rig, 80);
			Object.assign(rig.input, idleInput());
			rig.analog.steer = -0.12;
			let most = 0;
			rig.steps(90, () => (most = Math.max(most, tilt(rig.snapshot().quaternion))));
			return most;
		};
		expect(await ratio("suspension", roll)).toBeLessThan(0.7);
	});

	it("freios: a oitava parada seguida de 200 km/h continua curta", async () => {
		const eighth = (rig: VehicleRig) => {
			let distance = 0;
			for (let i = 0; i < 8; i++) distance = brakeFrom(200)(rig);
			return distance;
		};
		expect(await ratio("brakes", eighth)).toBeLessThan(0.93);
	});

	it("com tudo no nível Pista, assenta parado e não roda na curva", async () => {
		const parts = uniformParts(3);
		const rest = await measure(parts, (rig) => restScenario(rig, DT));
		expect(rest.nonFinite).toBe(false);
		expect(rest.drift).toBeLessThan(0.01);
		expect(rest.residualSpeed).toBeLessThan(0.01);
		const curve = await measure(parts, (rig) => skidpadScenario(rig, DT));
		expect(curve.maxSideslip).toBeLessThan(0.35);
	});
});
