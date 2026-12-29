import * as THREE from "three";
import { describe, expect, it } from "vitest";
import BrakeGlow from "../../src/render/BrakeGlow";
import { createVehicleTelemetry, createWheelTelemetry } from "../../src/vehicle/VehicleTelemetry";

const RADIUS = 0.33;

function setup() {
	const shared = new THREE.MeshStandardMaterial({ name: "brake_disc" });
	const wheels = Array.from({ length: 4 }, () => new THREE.Mesh(new THREE.CircleGeometry(0.2), shared));
	const telemetry = createVehicleTelemetry();
	telemetry.wheels.push(...Array.from({ length: 4 }, createWheelTelemetry));
	const glow = new BrakeGlow(wheels);
	const run = (seconds: number) => {
		for (let t = 0; t < seconds; t += 1 / 60) glow.update(telemetry, RADIUS, 1 / 60);
	};
	/** Freada a 1 g com ~45 m/s */
	const brake = () => {
		telemetry.brake = 1;
		for (const wheel of telemetry.wheels) {
			wheel.angularVelocity = 45 / RADIUS;
			wheel.longitudinalForce = -4000;
		}
	};
	return { shared, wheels, telemetry, glow, run, brake };
}

describe("BrakeGlow", () => {
	it("esquenta com a frenagem e esfria sozinho", () => {
		const { glow, run, brake, telemetry } = setup();
		brake();
		run(1);
		const hot = glow.heat[0];
		expect(hot).toBeGreaterThan(0.4);
		telemetry.brake = 0;
		run(10);
		expect(glow.heat[0]).toBeLessThan(0.2 * hot);
	});

	it("acelerar ou segurar o freio parado não esquenta", () => {
		const { glow, run, brake, telemetry } = setup();
		brake();
		telemetry.brake = 0;
		run(1);
		telemetry.brake = 1;
		for (const wheel of telemetry.wheels) wheel.angularVelocity = 0;
		run(1);
		expect(glow.heat).toEqual([0, 0, 0, 0]);
	});

	it("cada roda tem o próprio material e o do cache não muda", () => {
		const { shared, wheels, glow, run } = setup();
		expect(new Set(wheels.map((wheel) => wheel.material)).size).toBe(4);
		glow.warmTo(1);
		run(0.1);
		expect((wheels[0].material as THREE.MeshStandardMaterial).emissiveIntensity).toBeGreaterThan(0);
		expect(shared.emissive.getHex()).toBe(0);
	});
});
