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

	it("`cut` pedido cedo espera a tomada ser vista, escurece sem salto e segue nela até o fim", async () => {
		const { inspection, seen, run } = setup();
		run(0.5, true);
		let black: boolean | null = null;
		void inspection.cut().then((value) => (black = value));
		let light = inspection.fade;
		let waited = 0;
		for (; waited < 90 && black === null; waited++) {
			run(1 / 30, true);
			expect(Math.abs(light - inspection.fade)).toBeLessThan(0.25);
			light = inspection.fade;
			await Promise.resolve();
		}
		expect(black).toBe(true);
		expect(inspection.fade).toBe(0);
		expect(waited / 30).toBeGreaterThan(1);
		run(1, true);
		expect(inspection.fade).toBe(1);
		run(shots[0].duration - 0.5 - waited / 30 - 1 - 0.2, true);
		expect(seen).toEqual([shots[0].name]);
	});

	it("`cut` pedido perto do fim aproveita o corte para a próxima tomada", async () => {
		const { inspection, seen, run } = setup();
		run(shots[0].duration - 2, true);
		const cut = inspection.cut();
		run(1, true);
		expect(inspection.fade).toBe(1);
		run(1.1, true);
		expect(await cut).toBe(true);
		expect(seen).toEqual([shots[0].name, shots[1].name]);
	});

	it("sair no meio do corte avisa quem o pediu", async () => {
		const { inspection, run } = setup();
		run(2, true);
		const cut = inspection.cut();
		inspection.leave();
		expect(await cut).toBe(false);
		expect(await inspection.cut()).toBe(false);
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
