import * as THREE from "three";
import { describe, expect, it } from "vitest";
import MountainRange from "../../src/render/MountainRange";
import RoadWorld from "../../src/world/RoadWorld";

const STEP = 160;

function create() {
	const world = new RoadWorld(1, { add: () => {}, remove: () => {} });
	return { world, range: new MountainRange(world, new THREE.MeshBasicMaterial()) };
}

/** Cada ponto da malha na altura do seu lugar no mundo */
function expectInPlace({ world, range }: ReturnType<typeof create>): void {
	const { position, rise } = range.mesh.geometry.attributes;
	for (let i = 0; i < position.count; i += 37) {
		const x = range.mesh.position.x + position.getX(i);
		const z = range.mesh.position.z + position.getZ(i);
		const mountain = world.mountains.height(x, z);
		expect(rise.getX(i)).toBeCloseTo(mountain, 2);
		expect(position.getY(i)).toBeCloseTo(mountain + world.relief.height(x, z), 2);
	}
}

describe("MountainRange", () => {
	it("é montada aos poucos e só aparece completa", () => {
		const made = create();
		made.range.follow(0, 0);
		expect(made.range.mesh.visible).toBe(false);
		for (let frame = 0; frame < 40; frame++) made.range.follow(0, 0);
		expect(made.range.mesh.visible).toBe(true);
		expectInPlace(made);
	});

	it("continua no lugar depois de uma viagem mais longa que ela, com idas e voltas", () => {
		const made = create();
		const settle = (x: number, z: number) => {
			for (let frame = 0; frame < 40; frame++) made.range.follow(x, z);
			expect(made.range.mesh.position.x).toBe(Math.round(x / STEP) * STEP);
			expectInPlace(made);
		};
		settle(0, 0);
		// muda de lugar antes de acabar de montar
		for (let x = 0; x <= 15000; x += 130) made.range.follow(x, 0.2 * x);
		settle(15000, 3000);
		settle(14000, 2000);
		settle(0, 0);
	});
});
