import * as THREE from "three";
import { describe, expect, it } from "vitest";
import InspectionCamera, { createInspectionShots } from "../../src/camera/InspectionCamera";

const shots = createInspectionShots({
	halfLength: 2.3,
	wheel: [1.5, -0.5, 0.8],
	driver: [0.1, 0.4, -0.36],
	tailLight: [-2.2, 0, 0.6],
});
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

	it("a hora de revelar espera a tomada ser vista, sem mexer na luz nem no movimento dela", async () => {
		const { inspection, seen, run } = setup();
		run(0.5, true);
		let arrived: boolean | null = null;
		void inspection.revealTime().then((value) => (arrived = value));
		run(0.4, true);
		await Promise.resolve();
		expect(arrived).toBeNull();
		run(0.2, true);
		await Promise.resolve();
		expect(arrived).toBe(true);
		run(1, true);
		expect(inspection.fade).toBe(1);
		expect(seen).toEqual([shots[0].name]);
	});

	it("perto do fim da tomada, a revelação fica para a próxima", async () => {
		const { inspection, seen, run } = setup();
		run(shots[0].duration - 2, true);
		let arrived = false;
		void inspection.revealTime().then((value) => (arrived = value));
		run(2.5, true);
		await Promise.resolve();
		expect([arrived, seen]).toEqual([false, [shots[0].name, shots[1].name]]);
		run(0.7, true);
		await Promise.resolve();
		expect(arrived).toBe(true);
	});

	it("a revelação cabe em qualquer tomada do carro de luz, mesmo a 20 FPS", () => {
		for (const { duration, needsModel } of shots) if (!needsModel) expect(duration).toBeGreaterThan(1 + 2.6 + 0.1);
	});

	it("sair do passeio avisa quem espera a hora de revelar", async () => {
		const { inspection, run } = setup();
		const waiting = inspection.revealTime();
		run(0.5, true);
		inspection.leave();
		expect(await waiting).toBe(false);
		expect(await inspection.revealTime()).toBe(false);
	});

	it("ao sair, contorna o carro em vez de atravessá-lo", () => {
		const { inspection, camera } = setup();
		const behind = new THREE.Vector3(-5, 1, 0).applyQuaternion(vehicle.quaternion).add(vehicle.position);
		const step = () => {
			camera.position.copy(behind);
			camera.lookAt(vehicle.position);
			inspection.update(1 / 60, camera, vehicle, true);
			return Math.hypot(camera.position.x - vehicle.position.x, camera.position.z - vehicle.position.z);
		};
		const start = step();
		inspection.leave();
		const toCar = new THREE.Vector3();
		while (!inspection.finished) {
			expect(step()).toBeGreaterThan(start - 0.05);
			// e o carro não sai de vista
			toCar.copy(vehicle.position).sub(camera.position).normalize();
			expect(camera.getWorldDirection(new THREE.Vector3()).dot(toCar)).toBeGreaterThan(0.75);
		}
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
