import * as THREE from "three";
import { describe, expect, it } from "vitest";
import SceneMotion, { BOX_STRIDE, SHUTTER, WHEEL_STRIDE } from "../../src/render/motion/SceneMotion";

const SHAPE = { center: new THREE.Vector3(), half: new THREE.Vector3(2, 0.6, 0.9) };

function createCamera(x = 0): THREE.PerspectiveCamera {
	const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 1000);
	camera.position.set(x, 1, 0);
	camera.rotation.y = -Math.PI / 2;
	camera.updateMatrixWorld();
	return camera;
}

/** Anda com a câmera para +X por alguns quadros */
function drive(motion: SceneMotion, speed: number, fps: number, each?: (x: number) => void): THREE.PerspectiveCamera {
	let camera = createCamera();
	for (let frame = 0; frame < 4; frame++) {
		const x = (frame * speed) / fps;
		camera = createCamera(x);
		motion.begin(1 / fps, camera);
		each?.(x);
	}
	return camera;
}

/** Quanto um ponto do mundo, em pixels de uma tela de 2 unidades, andou durante a exposição */
function trail(motion: SceneMotion, camera: THREE.PerspectiveCamera, point: THREE.Vector3): number {
	const now = point.clone().project(camera);
	const before = now.clone().applyMatrix4(motion.reproject);
	return now.distanceTo(before) * motion.exposure;
}

describe("movimento da cena para o desfoque", () => {
	it("parado não há o que borrar, e o primeiro quadro não se compara com nada", () => {
		const motion = new SceneMotion();
		motion.begin(1 / 60, createCamera(50));
		expect(motion.active).toBe(false);
		drive(motion, 0, 60);
		expect(motion.active).toBe(false);
	});

	it("o rastro é o que se anda na exposição, igual em qualquer taxa de quadros", () => {
		const trails = [30, 60, 144].map((fps) => {
			const motion = new SceneMotion();
			const camera = drive(motion, 40, fps);
			return trail(motion, camera, new THREE.Vector3(camera.position.x + 30, 0, 5));
		});
		expect(trails[0]).toBeGreaterThan(0);
		for (const value of trails) expect(value / trails[1]).toBeCloseTo(1, 1);
	});

	it("o carro que anda junto com a câmera fica nítido, e a paisagem não", () => {
		const motion = new SceneMotion();
		const still = new THREE.Quaternion();
		drive(motion, 40, 60, (x) =>
			motion.addBox(1, { position: new THREE.Vector3(x + 6, 0.6, 0), quaternion: still }, SHAPE),
		);
		expect(motion.boxCount).toBe(1);
		const [now, before] = [0, 32].map((at) => {
			const matrix = new THREE.Matrix4().fromArray(motion.boxes, at);
			return new THREE.Vector3(1, 1, 1).applyMatrix4(matrix);
		});
		expect(now.distanceTo(before)).toBeLessThan(1e-5);
		const inverse = new THREE.Matrix4().fromArray(motion.boxes, 16);
		expect(now.applyMatrix4(inverse).x).toBeCloseTo(1, 3);
		expect(motion.boxes.length % BOX_STRIDE).toBe(0);
	});

	it("o pneu vai até a borracha de fora, cortado logo acima do piso", () => {
		const motion = new SceneMotion();
		const [radius, lift, outer] = [0.33, 0.006, 0.35];
		const half = new THREE.Vector3(outer, (outer + radius - lift) / 2, 0.15);
		const center = new THREE.Vector3(0, outer - half.y, 0);
		const pose = { position: new THREE.Vector3(6, radius, 0), quaternion: new THREE.Quaternion() };
		drive(motion, 40, 60);
		motion.addBox(1, pose, { center, half, round: true });
		const boxToClip = new THREE.Matrix4().fromArray(motion.boxes, 0);
		const clipToBox = new THREE.Matrix4().fromArray(motion.boxes, 16);
		const round = motion.boxes[48];
		/** A mesma conta do shader */
		const inside = (x: number, y: number) => {
			const place = new THREE.Vector3(x / half.x, (y - center.y) / half.y, 0);
			place.applyMatrix4(boxToClip).applyMatrix4(clipToBox);
			return Math.abs(place.y) <= 1 && Math.hypot(place.x, 1 - round * (1 - place.y)) <= 1;
		};
		for (let angle = -1.3; angle < 4.4; angle += 0.1) {
			const [x, y] = [0.337 * Math.cos(angle), 0.337 * Math.sin(angle)];
			expect(inside(x, y)).toBe(y > lift - radius);
			expect(inside(1.06 * x, 1.06 * y)).toBe(false);
		}
		expect(inside(0, -radius)).toBe(false);
	});

	it("a sombra do carro cabe no volume dela, e o sol abaixo do horizonte não faz nenhuma", () => {
		const motion = new SceneMotion();
		const pose = { position: new THREE.Vector3(6, 0.6, 0), quaternion: new THREE.Quaternion() };
		pose.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.7);
		const sun = new THREE.Vector3(0.5, 0.6, -0.4).normalize();
		const camera = drive(motion, 40, 60);
		motion.addShadow(pose, SHAPE, sun.clone().negate());
		expect(motion.shadowCount).toBe(0);
		motion.addShadow(pose, SHAPE, sun);
		expect(motion.shadowCount).toBe(1);

		const clipToVolume = new THREE.Matrix4().fromArray(motion.shadows, 0).invert();
		for (const [x, z] of [
			[1, 1],
			[1, -1],
			[-1, 1],
			[-1, -1],
		]) {
			// canto do teto, levado até o piso pela luz
			const top = new THREE.Vector3(x, 1, z)
				.multiply(SHAPE.half)
				.applyQuaternion(pose.quaternion)
				.add(pose.position);
			const ground = top.addScaledVector(sun, -top.y / sun.y);
			const place = ground.project(camera).applyMatrix4(clipToVolume);
			for (const value of place.toArray()) expect(Math.abs(value)).toBeLessThanOrEqual(1);
		}
		const toSun = new THREE.Vector3().fromArray(motion.shadows, 32).multiply(SHAPE.half);
		expect(toSun.applyQuaternion(pose.quaternion).distanceTo(sun)).toBeLessThan(1e-6);
	});

	it("roda girando com o carro parado também borra, até o limite do arco", () => {
		const motion = new SceneMotion();
		const place = [new THREE.Vector3(3, 0.3, 0), new THREE.Quaternion(), { radius: 0.33, width: 0.2 }] as const;
		motion.begin(1 / 60, createCamera());
		motion.addWheel(...place, 0.5);
		expect(motion.active).toBe(false);
		motion.addWheel(...place, 20);
		motion.addWheel(...place, -900);
		expect(motion.active).toBe(true);
		expect(motion.wheelCount).toBe(2);
		expect(motion.wheels[16]).toBeCloseTo(20 * SHUTTER, 5);
		expect(motion.wheels[WHEEL_STRIDE + 16]).toBeLessThan(Math.PI / 2);
	});

	it("corte de câmera não borra, e o zero do mundo pode andar no meio do caminho", () => {
		const motion = new SceneMotion();
		const camera = drive(motion, 40, 60);
		motion.begin(1 / 60, createCamera(camera.position.x + 200));
		expect(motion.active).toBe(false);

		const last = drive(motion, 40, 60);
		const usual = trail(motion, last, new THREE.Vector3(last.position.x + 30, 0, 5));
		motion.shiftOrigin(512, 0);
		const next = createCamera(last.position.x + 40 / 60 - 512);
		motion.begin(1 / 60, next);
		const shifted = trail(motion, next, new THREE.Vector3(next.position.x + 30, 0, 5));
		expect(shifted / usual).toBeCloseTo(1, 3);
	});
});
