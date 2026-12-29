import * as THREE from "three";
import { describe, expect, it } from "vitest";
import GroundOccluders from "../../src/render/GroundOccluders";

describe("GroundOccluders", () => {
	it("reduz uma caixa girada em Y à pegada orientada e às alturas da base e do topo", () => {
		const occluders = new GroundOccluders();
		const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.4);
		occluders.add(new THREE.Vector3(3, 0.8, -2), yaw, 2, 0.5, 1);

		expect(occluders.count).toBe(1);
		const [halfA, halfB, bottom, top] = occluders.extent[0].toArray();
		expect([halfA, halfB]).toEqual([1, 2]);
		expect(bottom).toBeCloseTo(0.3);
		expect(top).toBeCloseTo(1.3);
		// eixo da pegada: o Z local da caixa projetado no piso
		const [x, z, cos, sin] = occluders.footprint[0].toArray();
		expect([x, z]).toEqual([3, -2]);
		expect(cos).toBeCloseTo(Math.sin(0.4));
		expect(sin).toBeCloseTo(Math.cos(0.4));
	});

	it("caixa tombada usa como altura o eixo que ficou na vertical", () => {
		const occluders = new GroundOccluders();
		const roll = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
		occluders.add(new THREE.Vector3(0, 2, 0), roll, 2, 0.5, 1);

		const [halfA, halfB, bottom, top] = occluders.extent[0].toArray();
		expect([halfA, halfB]).toEqual([0.5, 1]);
		expect(bottom).toBeCloseTo(0);
		expect(top).toBeCloseTo(4);
	});

	it("begin zera a lista e volumes além do máximo são ignorados", () => {
		const occluders = new GroundOccluders();
		const position = new THREE.Vector3(0, 1, 0);
		const rotation = new THREE.Quaternion();
		for (let i = 0; i < GroundOccluders.MAX + 2; i++) occluders.add(position, rotation, 1, 1, 1);
		expect(occluders.count).toBe(GroundOccluders.MAX);
		occluders.begin();
		expect(occluders.count).toBe(0);
	});
});
