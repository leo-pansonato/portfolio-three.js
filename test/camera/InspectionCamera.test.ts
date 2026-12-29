import * as THREE from "three";
import { describe, expect, it } from "vitest";
import InspectionCamera, { createInspectionShots } from "../../src/camera/InspectionCamera";

const shots = createInspectionShots({ halfLength: 2.3, wheel: [1.5, -0.5, 0.8], driver: [0.1, 0.4, -0.36] });
const vehicle = {
	position: new THREE.Vector3(10, 1, -4),
	quaternion: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.7),
};

function setup() {
	const seen: string[] = [];
	const inspection = new InspectionCamera(shots, (name) => seen.push(name));
	const camera = new THREE.PerspectiveCamera(60);
	/** Como no jogo: a câmera normal escreve a pose dela antes, a cada quadro */
	const run = (seconds: number, complete: boolean) => {
		for (let t = 0; t < seconds; t += 1 / 30) {
			camera.position.set(0, 5, 0);
			camera.quaternion.identity();
			camera.fov = 60;
			inspection.update(1 / 30, camera, vehicle, complete);
		}
	};
	return { seen, inspection, camera, run };
}

const total = shots.reduce((sum, shot) => sum + shot.duration, 0);

describe("InspectionCamera", () => {
	it("passa por todas as tomadas em laço; o painel só com o modelo completo", () => {
		const complete = setup();
		complete.run(total + 1, true);
		expect(complete.seen).toEqual([...shots.map((shot) => shot.name), shots[0].name]);

		const loading = setup();
		loading.run(total + 1, false);
		expect(loading.seen).not.toContain("painel");
	});

	it("acompanha o carro e nunca encosta no piso", () => {
		const { camera, run } = setup();
		for (let i = 0; i < 40; i++) {
			run(1, true);
			expect(camera.position.distanceTo(vehicle.position)).toBeLessThan(5);
			// o piso fica ~0,77 m abaixo do centro do chassi
			expect(camera.position.y - vehicle.position.y).toBeGreaterThan(-0.75);
		}
	});

	it("escurece no corte e fica clara no meio da tomada", () => {
		const { inspection, run } = setup();
		run(shots[0].duration / 2, true);
		expect(inspection.fade).toBe(1);
		run(shots[0].duration / 2 - 0.03, true);
		expect(inspection.fade).toBeLessThan(0.1);
	});

	it("ao sair, chega sem salto à câmera do jogo", () => {
		const { inspection, camera, run } = setup();
		run(2, true);
		const before = camera.position.clone();
		inspection.leave();
		run(1 / 30, true);
		expect(camera.position.distanceTo(before)).toBeLessThan(0.1);
		run(1.2, true);
		expect(inspection.finished).toBe(true);
		expect(camera.position.toArray()).toEqual([0, 5, 0]);
		expect(camera.fov).toBe(60);
		expect(inspection.fade).toBeCloseTo(1);
	});
});
