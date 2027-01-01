import { describe, expect, it } from "vitest";
import { SURFACES } from "../../src/data/surfaces";
import { getVehicleDefinition } from "../../src/data/vehicles";
import { STOCK_BUILD, VehicleBuild } from "../../src/data/vehicles/build";
import { PartKind, STOCK_PARTS, uniformParts } from "../../src/data/vehicles/parts";
import { TUNING_KINDS, TUNING_RANGES } from "../../src/data/vehicles/tuning";
import { buildVehicle } from "../../src/game/garage/buildVehicle";
import { withParts, withTuning } from "../support/builds";
import { restScenario, skidpadScenario, tilt } from "../support/scenarios";
import { idleInput } from "../support/sim";
import { SplitSurface } from "../support/surface";
import { createVehicleRig, VehicleRig } from "../support/vehicleRig";

const DT = 1 / 60;

describe.each(["bmw_f82", "mercedes_g63"])("efeito das peças ao dirigir (%s)", (id) => {
	async function measure<T>(build: VehicleBuild, test: (rig: VehicleRig) => T, sand = false): Promise<T> {
		const surface = sand ? new SplitSurface(SURFACES.compactSand, SURFACES.compactSand) : undefined;
		const rig = await createVehicleRig(buildVehicle(getVehicleDefinition(id)!, build), DT, 20_000, surface);
		rig.steps(120);
		const result = test(rig);
		rig.dispose();
		return result;
	}

	/** Valor com a peça no nível Pista ÷ valor de fábrica */
	async function ratio(kind: PartKind, test: (rig: VehicleRig) => number, sand = false): Promise<number> {
		return (
			(await measure(withParts({ ...STOCK_PARTS, [kind]: 3 }), test, sand)) /
			(await measure(STOCK_BUILD, test, sand))
		);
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
		const build = withParts(uniformParts(3));
		const rest = await measure(build, (rig) => restScenario(rig, DT));
		expect(rest.nonFinite).toBe(false);
		expect(rest.drift).toBeLessThan(0.01);
		expect(rest.residualSpeed).toBeLessThan(0.01);
		const curve = await measure(build, (rig) => skidpadScenario(rig, DT));
		expect(curve.maxSideslip).toBeLessThan(0.35);
	});

	it("ajustes: nos dois extremos, com tudo de corrida, assenta parado e freia em pé", async () => {
		for (const side of [0, 1]) {
			const tuning = Object.fromEntries(TUNING_KINDS.map((kind) => [kind, TUNING_RANGES[kind][side]]));
			const build = { ...withTuning(tuning), parts: uniformParts(3) };
			const rest = await measure(build, (rig) => restScenario(rig, DT));
			expect(rest.nonFinite).toBe(false);
			expect(rest.drift).toBeLessThan(0.01);
			const stop = await measure(build, (rig) => [brakeFrom(160)(rig), tilt(rig.snapshot().quaternion)]);
			expect(stop[0]).toBeLessThan(110);
			expect(stop[1]).toBeLessThan(0.05);
		}
	});

	it("rebaixado, repousa no batente sem vibrar", async () => {
		const build = { ...withTuning({ rideHeight: TUNING_RANGES.rideHeight[0] }), parts: uniformParts(3) };
		const loads = await measure(build, (rig) => {
			const seen: number[] = [];
			rig.steps(300);
			rig.steps(60, () => seen.push(rig.physics.suspension.wheels[0].force));
			return seen;
		});
		expect(Math.max(...loads) - Math.min(...loads)).toBeLessThan(20);
	});

	it("marchas mais curtas giram mais o motor; a barra traseira firme faz o carro girar mais na curva", async () => {
		const at80 = (rig: VehicleRig) => {
			accelerate(rig, 80);
			rig.steps(60);
			return rig.state.gear;
		};
		expect(await measure(withTuning({ finalDrive: 15 }), at80)).toBeGreaterThanOrEqual(
			await measure(withTuning({ finalDrive: -15 }), at80),
		);
		// ângulo da roda traseira de fora: cresce quando a traseira escapa mais
		const rearSlip = (rig: VehicleRig) => {
			accelerate(rig, 90);
			Object.assign(rig.input, idleInput(), { left: true });
			rig.steps(60);
			return Math.abs(rig.physics.telemetry.wheels[3].slipAngle);
		};
		const firm = await measure(withTuning({ rearBar: 50, frontBar: -50 }), rearSlip);
		expect(firm).toBeGreaterThan(1.05 * (await measure(withTuning({ rearBar: -50, frontBar: 50 }), rearSlip)));
	});
});
