import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { NIGHT_LAYER } from "../../src/render/layers";
import NightStage, { waveRadius } from "../../src/render/NightStage";

const pose = { position: new THREE.Vector3(3, 0, -2), quaternion: new THREE.Quaternion() };

function setup() {
	const scene = new THREE.Scene();
	const ground = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
	scene.add(ground);
	const night = new NightStage(scene);
	night.coverRoad(ground);
	const run = (seconds: number) => {
		for (let t = 0; t < seconds; t += 1 / 60) night.update(1 / 60, 0.5, pose, 2);
	};
	return { scene, ground, night, run };
}

describe("NightStage", () => {
	it("fica só na camada da madrugada", () => {
		const { scene, ground } = setup();
		const real = new Set<THREE.Object3D>([scene, ground]);
		scene.traverse((object) => {
			if (!real.has(object)) expect(object.layers.mask).toBe(1 << NIGHT_LAYER);
		});
	});

	it("só termina depois de `startWave`, com a onda no horizonte", () => {
		const { night, run } = setup();
		run(5);
		expect(night.finished).toBe(false);
		night.startWave();
		run(1);
		expect(night.finished).toBe(false);
		expect(night.isWavePastCar).toBe(true);
		run(1);
		expect(night.finished).toBe(true);
		night.reset();
		run(3);
		expect(night.finished).toBe(false);
	});

	it("a onda só cresce e passa do fim da pista visível", () => {
		expect(waveRadius(-0.1)).toBe(0);
		for (let t = 0; t < 1.5; t += 0.1) expect(waveRadius(t + 0.1)).toBeGreaterThan(waveRadius(t));
		expect(waveRadius(1.5)).toBeGreaterThan(1000);
	});

	it("dispose devolve a cena como estava e não libera a geometria do piso", () => {
		const { scene, ground, night } = setup();
		const disposed = vi.fn();
		ground.geometry.addEventListener("dispose", disposed);
		night.dispose();
		expect(scene.children).toEqual([ground]);
		expect(ground.children).toHaveLength(0);
		expect(disposed).not.toHaveBeenCalled();
	});
});
