import { describe, expect, it } from "vitest";
import { getVehicleDefinition } from "../../src/data/vehicles";
import { idleInput } from "../support/sim";
import { createVehicleRig, VehicleRig } from "../support/vehicleRig";

const DT = 1 / 60;

function accelerateTo(rig: VehicleRig, kmh: number): void {
	Object.assign(rig.input, idleInput(), { throttle: true });
	for (let i = 0; i < 3600 && rig.physics.forwardSpeed() < kmh / 3.6; i++) rig.steps(1);
}

/** Freia até `kmh` e devolve a distância (m) */
function brakeTo(rig: VehicleRig, kmh: number): number {
	Object.assign(rig.input, idleInput(), { brake: true });
	let distance = 0;
	for (let i = 0; i < 1800 && rig.physics.forwardSpeed() > kmh / 3.6; i++) {
		rig.steps(1);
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
			console.log(
				id,
				distances.map((d) => d.toFixed(0)).join(" "),
				"|",
				temperatures.map((t) => t.toFixed(0)).join(" "),
			);

		expect(temperatures[0]).toBeLessThan(300);
		expect(distances[2] / distances[0]).toBeCloseTo(1, 1);
		expect(distances[11]).toBeGreaterThan(distances[0] * 1.1);
	});
});
