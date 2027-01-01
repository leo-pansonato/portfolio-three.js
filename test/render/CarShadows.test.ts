import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import CarShadows, { mergeCasters, ShadowCaster } from "../../src/render/garage/CarShadows";

const box = (x: number, castShadow = true) => {
	const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
	mesh.position.x = x;
	mesh.castShadow = castShadow;
	return mesh;
};

const createCar = (...objects: THREE.Object3D[]) => ({
	objects,
	pose: { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() },
});

function createShadows() {
	/** Pontos de luz de cada vez que o mapa foi refeito */
	const draws: number[] = [];
	const renderer = {
		getClearColor: (color: THREE.Color) => color,
		getClearAlpha: () => 1,
		setClearColor: vi.fn(),
		getRenderTarget: () => null,
		setRenderTarget: vi.fn(),
		render: (mesh: THREE.Mesh<THREE.InstancedBufferGeometry>) => draws.push(mesh.geometry.instanceCount),
	};
	return { draws, shadows: new CarShadows(renderer as unknown as THREE.WebGLRenderer) };
}

describe("mergeCasters", () => {
	it("junta só as malhas que fazem sombra, nos eixos do chassi", () => {
		const car: ShadowCaster = createCar(box(10), box(12), box(50, false));
		(car.pose.position as THREE.Vector3).set(10, 0, 0);
		const geometry = mergeCasters(car);
		geometry.computeBoundingBox();
		expect(geometry.boundingBox!.min.toArray()).toEqual([-0.5, -0.5, -0.5]);
		expect(geometry.boundingBox!.max.toArray()).toEqual([2.5, 0.5, 0.5]);
		// os 24 vértices de cada caixa são 8 cantos, e os triângulos continuam os 12 dela
		expect(geometry.attributes.position.count).toBe(16);
		expect(geometry.index!.count).toBe(2 * 12 * 3);
	});

	it("descarta o que é menor que o detalhe da sombra", () => {
		const small = box(0);
		small.scale.setScalar(0.01);
		expect(mergeCasters(createCar(small)).index!.count).toBe(0);
	});
});

describe("CarShadows", () => {
	it("só refaz o mapa quando o carro anda, com menos pontos de luz, e completa ao parar", () => {
		const { draws, shadows } = createShadows();
		const car = createCar(box(0));
		shadows.set(0, car);
		shadows.set(0, car);
		expect(draws).toEqual([144]);
		car.pose.position.x = 0.1;
		shadows.set(0, car);
		expect(draws).toEqual([144, 36]);
		shadows.set(0, car);
		shadows.set(0, car);
		expect(draws).toEqual([144, 36, 144]);
		shadows.dispose();
	});

	it("perto do portão entra a luz de fora", () => {
		const { draws, shadows } = createShadows();
		const car = createCar(box(0));
		car.pose.position.x = 7;
		shadows.set(1, car);
		expect(draws).toEqual([192]);
		shadows.dispose();
	});

	it("o carro que sai limpa a faixa dele uma vez; vaga sempre vazia não custa nada", () => {
		const { draws, shadows } = createShadows();
		shadows.set(2, null);
		expect(draws).toHaveLength(0);
		shadows.set(2, createCar(box(0)));
		shadows.set(2, null);
		shadows.set(2, null);
		expect(draws).toHaveLength(2);
		shadows.dispose();
	});
});
