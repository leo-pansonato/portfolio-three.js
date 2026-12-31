import * as THREE from "three";
import { describe, expect, it } from "vitest";
import BrakeGlow, { discGlow } from "../../src/render/BrakeGlow";
import { createWheelTelemetry } from "../../src/vehicle/VehicleTelemetry";

function setup() {
	const shared = new THREE.MeshStandardMaterial({ name: "brake_disc" });
	const meshes = Array.from({ length: 4 }, () => new THREE.Mesh(new THREE.CircleGeometry(0.2), shared));
	const wheels = Array.from({ length: 4 }, createWheelTelemetry);
	const glow = new BrakeGlow(meshes);
	const light = (i: number) => (meshes[i].material as THREE.MeshStandardMaterial).emissive;
	return { shared, meshes, wheels, glow, light };
}

/** Luminância da luz do disco (radiância relativa) */
function luminance(temperature: number): number {
	const { r, g, b } = discGlow(temperature, new THREE.Color());
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

describe("discGlow", () => {
	it("não brilha até o ferro ficar perto da incandescência", () => {
		for (const temperature of [25, 100, 300, 490]) expect(luminance(temperature)).toBe(0);
		expect(luminance(560)).toBeGreaterThan(0);
	});

	it("clareia e vai do vermelho ao laranja com a temperatura, até um teto", () => {
		const steps = [500, 600, 700, 800, 900];
		for (let i = 1; i < steps.length; i++) {
			expect(luminance(steps[i])).toBeGreaterThan(luminance(steps[i - 1]));
			const [cool, hot] = [steps[i - 1], steps[i]].map((t) => discGlow(t, new THREE.Color()));
			expect(hot.g / hot.r).toBeGreaterThanOrEqual(cool.g / cool.r);
		}
		expect(luminance(2000)).toBe(luminance(980));
		expect(luminance(980)).toBeLessThan(0.33);
	});
});

describe("BrakeGlow", () => {
	it("cada disco segue a temperatura da própria roda, e o material do cache não muda", () => {
		const { shared, meshes, wheels, glow, light } = setup();
		wheels[0].brakeTemperature = 800;
		wheels[1].brakeTemperature = 300;
		glow.update(wheels, 1 / 60);
		expect(new Set(meshes.map((mesh) => mesh.material)).size).toBe(4);
		expect(light(0).r).toBeGreaterThan(0.5);
		expect(light(1).r).toBe(0);
		expect(shared.emissive.getHex()).toBe(0);
	});

	it("o calor só visual aparece com a física fria e some sozinho", () => {
		const { wheels, glow, light } = setup();
		glow.warmTo(800);
		glow.update(wheels, 1 / 60);
		expect(light(3).r).toBeGreaterThan(0.5);
		for (let t = 0; t < 5; t += 1 / 60) glow.update(wheels, 1 / 60);
		expect(light(3).r).toBe(0);
	});
});
