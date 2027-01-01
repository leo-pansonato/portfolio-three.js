import * as THREE from "three";
import { describe, expect, it } from "vitest";
import GarageCamera from "../../src/camera/GarageCamera";
import garage from "../../src/data/world/garage.json";

const DT = 1 / 60;
const [FIRST, SECOND] = garage.bays;

function setup(reducedMotion = false) {
	const garageCamera = new GarageCamera(FIRST, reducedMotion);
	const camera = new THREE.PerspectiveCamera(60);
	const vehicle = { position: new THREE.Vector3(0, 0.8, FIRST), quaternion: new THREE.Quaternion() };
	/** Como no jogo: a câmera de perseguição escreve a pose dela antes, a cada quadro */
	const step = () => {
		camera.position.set(-6, 2, vehicle.position.z);
		camera.lookAt(vehicle.position);
		camera.fov = 60;
		garageCamera.update(DT, camera, vehicle);
	};
	const run = (seconds: number) => {
		for (let t = 0; t < seconds; t += DT) step();
	};
	return { garageCamera, camera, vehicle, step, run };
}

describe("GarageCamera", () => {
	it("chega à outra vaga em menos de 1 s, sem salto, mesmo mudando de ideia no caminho", () => {
		const { garageCamera, camera, step, run } = setup();
		run(1);
		const rest = camera.position.z - FIRST;
		const last = camera.position.clone();
		const check = (frames: number) => {
			for (let i = 0; i < frames; i++) {
				step();
				expect(camera.position.distanceTo(last)).toBeLessThan(0.35);
				last.copy(camera.position);
			}
		};
		garageCamera.lookAt(SECOND);
		check(15);
		garageCamera.lookAt(FIRST);
		check(10);
		garageCamera.lookAt(SECOND);
		check(57);
		expect(camera.position.z).toBeCloseTo(SECOND + rest, 0);
		expect(garageCamera.fade).toBe(1);
	});

	it("vai de uma vista do carro a qualquer outra sem entrar em carro nenhum nem sair da sala", () => {
		const views = ["bay", "tuning", "adjust", "front", "wheel", "side", "rear"] as const;
		for (const bay of garage.bays)
			for (const from of views)
				for (const to of views) {
					const garageCamera = new GarageCamera(bay, true);
					garageCamera.show(from);
					// com menos movimento, a vista muda na hora; daqui em diante, desliza
					Object.assign(garageCamera, { reducedMotion: false });
					garageCamera.show(to);
					const camera = new THREE.PerspectiveCamera();
					const vehicle = { position: new THREE.Vector3(0, 0.8, bay), quaternion: new THREE.Quaternion() };
					for (let t = 0; t < 2; t += DT) {
						garageCamera.update(DT, camera, vehicle);
						const { x, y, z } = camera.position;
						const inCar = garage.bays.some((other) => Math.abs(x) < 2.6 && Math.abs(z - other) < 1.25);
						expect(inCar && y < 2.1, `${from} → ${to}, vaga ${bay}, ${x.toFixed(1)} ${z.toFixed(1)}`).toBe(
							false,
						);
						expect(x > garage.room.x[0] + 0.3 && x < garage.room.x[1] - 0.3).toBe(true);
						expect(z > garage.room.z[0] + 0.3 && z < garage.room.z[1] - 0.3).toBe(true);
					}
				}
	});

	it("na saída, contorna o carro, dentro da sala, até a câmera do jogo", () => {
		const { garageCamera, camera, vehicle, step, run } = setup();
		run(1);
		garageCamera.leave(false);
		const last = camera.position.clone();
		const local = new THREE.Vector3();
		while (!garageCamera.finished) {
			step();
			expect(camera.position.distanceTo(last)).toBeLessThan(0.3);
			last.copy(camera.position);
			local.copy(camera.position).sub(vehicle.position);
			// fora da carroceria, com folga
			expect(Math.abs(local.x) > 2.5 || Math.abs(local.z) > 1.1).toBe(true);
			expect(camera.position.z).toBeLessThan(garage.room.z[1] - 0.3);
			expect(camera.position.x).toBeLessThan(garage.room.x[1]);
		}
		expect(camera.position.x).toBeCloseTo(-6);
		expect(camera.fov).toBe(60);
	});

	it("com menos movimento, troca de vaga e sai com cortes", () => {
		const { garageCamera, camera, step, run } = setup(true);
		run(1);
		const from = camera.position.z;
		garageCamera.lookAt(SECOND);
		step();
		expect(camera.position.z - from).toBeCloseTo(SECOND - FIRST);
		expect(garageCamera.fade).toBeLessThan(0.1);
		garageCamera.leave(false);
		step();
		expect(camera.position.x).toBe(-6);
		expect([garageCamera.finished, garageCamera.fade < 0.1]).toEqual([false, true]);
		run(0.5);
		expect(garageCamera.finished).toBe(true);
	});
});
