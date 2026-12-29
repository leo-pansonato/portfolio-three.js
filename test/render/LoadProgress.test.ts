import * as THREE from "three";
import { describe, expect, it } from "vitest";
import LoadProgress from "../../src/loaders/LoadProgress";

describe("LoadProgress", () => {
	it("segue arquivos e shaders, nunca recua quando o total cresce e só chega a 1 depois de `complete`", () => {
		let shaders = 0;
		const manager = new THREE.LoadingManager();
		const progress = new LoadProgress(() => shaders, manager);
		const settle = () => {
			for (let i = 0; i < 600; i++) progress.update(1 / 60);
			return progress.value;
		};
		manager.onProgress("a", 10, 20);
		const half = settle();
		expect(half).toBeCloseTo(0.275, 3);
		manager.onProgress("b", 11, 60);
		expect(settle()).toBeGreaterThanOrEqual(half);
		manager.onProgress("c", 60, 60);
		expect(settle()).toBeCloseTo(0.55, 3);
		shaders = 1;
		expect(settle()).toBeCloseTo(0.92, 3);
		shaders = 0.7;
		expect(settle()).toBeCloseTo(0.92, 3);

		progress.complete();
		expect(settle()).toBeCloseTo(1, 3);
		manager.onProgress("troca de veículo", 61, 80);
		expect(settle()).toBeCloseTo(1, 3);
	});
});
