import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { shadowView, updateShadowView } from "../../src/render/shadowView";

const { shadowViewer, shadowLeft, shadowRight, shadowReach } = shadowView;

describe("o que a câmera vê, para as sombras", () => {
	const camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 1000);
	camera.position.set(40, 3, -20);
	camera.rotation.set(-0.15, 0.8, 0.05, "YXZ");
	camera.updateMatrixWorld();
	updateShadowView(camera);
	const inside = (point: THREE.Vector3) => {
		const from = point.clone().sub(shadowViewer.value);
		return from.dot(shadowLeft.value) >= 0 && from.dot(shadowRight.value) >= 0;
	};

	it("tudo o que está na imagem fica dentro, e o que está atrás ou bem ao lado, fora", () => {
		for (const x of [-1, 0, 1])
			for (const y of [-1, 0, 1])
				for (const z of [0, 0.99]) expect(inside(new THREE.Vector3(x, y, z).unproject(camera))).toBe(true);
		expect(inside(camera.localToWorld(new THREE.Vector3(0, 0, 10)))).toBe(false);
		for (const side of [-1, 1])
			expect(inside(camera.localToWorld(new THREE.Vector3(side * 30, 0, -10)))).toBe(false);
	});

	it("o canto mais longe de uma cascata está ao alcance dela", () => {
		const far = 200;
		const high = far * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
		const wide = high * camera.aspect;
		const width = 2 * Math.hypot(high, wide);
		expect(shadowReach.value * width).toBeGreaterThan(Math.hypot(far, high, wide));
	});
});
