import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import DawnTransition from "../../src/render/DawnTransition";
import { NIGHT_LAYER } from "../../src/render/layers";
import NightStage from "../../src/render/NightStage";

const pose = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
const NIGHT = 1 << NIGHT_LAYER;

function setup() {
	const scene = new THREE.Scene();
	const camera = new THREE.PerspectiveCamera();
	const dawn = new DawnTransition(new NightStage(scene), camera);
	const run = (seconds: number) => {
		for (let t = 0; t < seconds; t += 1 / 60) dawn.update(1 / 60, pose, 2);
	};
	return { camera, dawn, run, night: scene.getObjectByName("madrugada")! };
}

describe("DawnTransition", () => {
	it("cobre, revela pela onda e devolve a câmera ao cenário; toca de novo do mesmo jeito", async () => {
		const { camera, dawn, run, night } = setup();
		expect(night.visible).toBe(false);
		for (let i = 0; i < 2; i++) {
			dawn.cover();
			run(5);
			expect([camera.layers.mask, night.visible, dawn.active]).toEqual([NIGHT, true, true]);

			const past = vi.fn();
			const revealing = dawn.reveal().then(past);
			run(0.3);
			await Promise.resolve();
			expect(past).not.toHaveBeenCalled();
			expect(camera.layers.mask).toBe(NIGHT | 1);
			run(0.6);
			await revealing;
			expect(dawn.active).toBe(true);
			run(1.5);
			expect([camera.layers.mask, night.visible, dawn.active]).toEqual([1, false, false]);
		}
	});

	it("`drop` mostra o cenário de uma vez e não deixa ninguém esperando a onda", async () => {
		const { camera, dawn } = setup();
		dawn.cover();
		const revealing = dawn.reveal();
		dawn.drop();
		await revealing;
		expect(camera.layers.mask).toBe(1);
		await dawn.reveal();
		expect(dawn.active).toBe(false);
	});
});
