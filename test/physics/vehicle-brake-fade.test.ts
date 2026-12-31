import { describe, expect, it } from "vitest";
import { getVehicleDefinition } from "../../src/data/vehicles";
import { brakeScrape } from "../../src/vehicle/brakeScrape";
import { idleInput } from "../support/sim";
import { createVehicleRig, VehicleRig } from "../support/vehicleRig";

const DT = 1 / 60;

function accelerateTo(rig: VehicleRig, kmh: number): void {
	Object.assign(rig.input, idleInput(), { throttle: true });
	for (let i = 0; i < 3600 && rig.physics.forwardSpeed() < kmh / 3.6; i++) rig.steps(1);
}

/** Freia até `kmh` e devolve a distância (m); `each` a cada passo */
function brakeTo(rig: VehicleRig, kmh: number, each?: () => void): number {
	Object.assign(rig.input, idleInput(), { brake: true });
	let distance = 0;
	for (let i = 0; i < 1800 && rig.physics.forwardSpeed() > kmh / 3.6; i++) {
		rig.steps(1);
		each?.();
		distance += rig.physics.forwardSpeed() * DT;
	}
	return distance;
}

describe.each(["bmw_f82", "mercedes_g63"])("freio quente (%s)", (id) => {
	it("uma freada forte não perde força; várias seguidas alongam a parada", async () => {
		const rig = await createVehicleRig(getVehicleDefinition(id)!, DT, 20_000);
		const hottest = () => Math.max(...rig.physics.telemetry.wheels.map((wheel) => wheel.brakeTemperature));
		rig.steps(120);
		const distances: number[] = [];
		const temperatures: number[] = [];
		for (let i = 0; i < 12; i++) {
			accelerateTo(rig, 180);
			distances.push(brakeTo(rig, 60));
			temperatures.push(hottest());
		}
		rig.dispose();

		expect(temperatures[0]).toBeLessThan(300);
		expect(distances[2] / distances[0]).toBeCloseTo(1, 1);
		expect(distances[11]).toBeGreaterThan(distances[0] * 1.1);
	});

	it("o disco raspa antes de o freio perder força, e só freando", async () => {
		const definition = getVehicleDefinition(id)!;
		const { fadeTemperature } = definition.configs.brakeDiscs;
		const rig = await createVehicleRig(definition, DT, 20_000);
		const { wheels } = rig.physics.telemetry;
		const scrape = () => Math.max(...wheels.map((wheel) => brakeScrape(wheel, fadeTemperature)));
		rig.steps(120);
		let first = 0;
		for (let i = 0; i < 12 && first === 0; i++) {
			accelerateTo(rig, 180);
			expect(scrape()).toBe(0);
			brakeTo(rig, 60, () => {
				if (first === 0 && scrape() > 0) first = Math.max(...wheels.map((wheel) => wheel.brakeTemperature));
			});
		}
		rig.dispose();
		expect(first).toBeGreaterThan(fadeTemperature - 90);
		expect(first).toBeLessThan(fadeTemperature);
	});

	it("levar os discos ao limite não tira força, e não esfria os que já passaram dele", async () => {
		const definition = getVehicleDefinition(id)!;
		const { fadeTemperature } = definition.configs.brakeDiscs;
		const rig = await createVehicleRig(definition, DT, 20_000);
		const { wheels } = rig.physics.telemetry;
		rig.physics.heatBrakes();
		rig.steps(2);
		for (const wheel of wheels) {
			expect(wheel.brakeTemperature).toBeGreaterThan(fadeTemperature - 1);
			expect(wheel.brakeEfficiency).toBe(1);
		}
		accelerateTo(rig, 180);
		rig.physics.heatBrakes();
		brakeTo(rig, 60);
		const hot = wheels[0].brakeTemperature;
		expect(wheels[0].brakeEfficiency).toBeLessThan(1);
		rig.physics.heatBrakes();
		rig.steps(1);
		expect(wheels[0].brakeTemperature).toBeCloseTo(hot, 0);
		rig.dispose();
	});
});
