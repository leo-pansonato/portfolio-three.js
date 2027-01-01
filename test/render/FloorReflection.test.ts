import * as THREE from "three";
import { beforeEach, describe, expect, it } from "vitest";
import FloorReflection from "../../src/render/garage/FloorReflection";
import { MIRROR_LAYER } from "../../src/render/layers";

const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 100);
camera.position.set(4, 1.6, 3);
camera.lookAt(0, 0.6, 0);

/** Posição na tela (−1 a 1) */
const onScreen = (point: THREE.Vector3, toClip: THREE.Matrix4) => point.clone().applyMatrix4(toClip);

describe("FloorReflection", () => {
	let drawn: THREE.Camera[];
	let scene: THREE.Scene;
	let reflection: FloorReflection;
	const car = new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry()));

	beforeEach(() => {
		drawn = [];
		scene = new THREE.Scene();
		const nothing = () => {};
		const renderer = {
			shadowMap: { autoUpdate: true },
			getDrawingBufferSize: (size: THREE.Vector2) => size.set(1920, 1080),
			getClearColor: nothing,
			getClearAlpha: () => 1,
			setClearColor: nothing,
			getRenderTarget: () => null,
			setRenderTarget: nothing,
			clear: nothing,
			render: (_scene: THREE.Scene, used: THREE.Camera) => drawn.push(used),
		};
		reflection = new FloorReflection(renderer as unknown as THREE.WebGLRenderer, scene);
	});

	it("encosta no piso e mostra o que está acima dele na altura espelhada", () => {
		reflection.setScale(0.5);
		reflection.set(0, [car]);
		reflection.render(camera);
		expect(drawn).toHaveLength(1);

		const direct = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
		const mirrored = reflection.uniforms.mirrorToClip.value;
		for (const [x, y, z] of [
			[0, 0, 0],
			[1, 0, -0.5],
			[0.5, 1.2, 0.3],
		]) {
			const seen = onScreen(new THREE.Vector3(x, y, z), mirrored);
			const expected = onScreen(new THREE.Vector3(x, -y, z), direct);
			// a câmera espelhada troca os lados da imagem
			expect(seen.x).toBeCloseTo(-expected.x, 6);
			expect(seen.y).toBeCloseTo(expected.y, 6);
			expect(seen.z).toBeCloseTo(expected.z, 6);
		}
		// sem inversão, as faces continuam viradas para o lado certo
		expect(drawn[0].matrixWorld.determinant()).toBeCloseTo(1, 6);
	});

	it("só desenha com carro, com a opção ligada e fora da madrugada", () => {
		reflection.render(camera);
		reflection.setScale(0.5);
		reflection.render(camera);
		reflection.set(0, [car]);
		const night = camera.clone();
		night.layers.set(1);
		reflection.render(night);
		expect(drawn).toHaveLength(0);
		expect(reflection.uniforms.mirrorView.value.w).toBe(0);

		reflection.render(camera);
		expect(drawn).toHaveLength(1);
		expect(reflection.uniforms.mirrorView.value.w).toBe(1);
		expect(car.children[0].layers.isEnabled(MIRROR_LAYER)).toBe(true);
		expect(car.children[0].layers.isEnabled(0)).toBe(true);
	});

	it("parada, reaproveita a imagem; ao mover câmera ou carro, desenha de novo", () => {
		reflection.setScale(0.5);
		reflection.set(0, [car]);
		for (let i = 0; i < 8; i++) reflection.render(camera);
		expect(drawn).toHaveLength(1);
		expect(reflection.uniforms.mirrorView.value.w).toBe(1);
		reflection.render(camera);
		expect(drawn).toHaveLength(2);

		car.position.x += 0.01;
		reflection.render(camera);
		expect(drawn).toHaveLength(3);
		const nearer = camera.clone();
		nearer.position.y -= 0.01;
		reflection.render(nearer);
		expect(drawn).toHaveLength(4);
	});

	it("espera o sol criar os mapas de sombra", () => {
		const sun = new THREE.DirectionalLight();
		sun.castShadow = true;
		scene.add(sun);
		reflection.setScale(0.5);
		reflection.set(0, [car]);
		reflection.render(camera);
		expect(drawn).toHaveLength(0);
	});
});
