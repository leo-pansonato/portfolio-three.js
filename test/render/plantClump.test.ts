import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createClump } from "../../src/render/plantClump";

/** Tufo de três quadros de 0,2 m de largura, com o pé no chão, como os compilados */
function createTuft(): THREE.BufferGeometry {
	const tuft = new THREE.BufferGeometry();
	const corners = [0, 1, 2].flatMap((card) => {
		const [x, z] = [0.1 * Math.cos(card * 2.09), 0.1 * Math.sin(card * 2.09)];
		return [-x, 0, -z, x, 0, z, x, 0.3, z, -x, 0.3, -z];
	});
	tuft.setAttribute("position", new THREE.Float32BufferAttribute(corners, 3));
	tuft.setAttribute("normal", new THREE.Float32BufferAttribute(Array(12).fill([0, 1, 0]).flat(), 3));
	tuft.setAttribute("uv", new THREE.Float32BufferAttribute(Array(3).fill([0, 0, 1, 0, 1, 1, 0, 1]).flat(), 2));
	tuft.setIndex([0, 4, 8].flatMap((at) => [0, 1, 2, 0, 2, 3].map((i) => i + at)));
	return tuft;
}

describe("createClump", () => {
	it("mantém o tufo do meio e põe os outros em volta, no chão e mais baixos", () => {
		const tuft = createTuft();
		const clump = createClump(tuft, [3, 2, 2]);
		const position = clump.getAttribute("position");
		expect(position.count).toBe(7 * 4);
		expect(clump.getIndex()!.count).toBe(7 * 6);
		expect(Math.max(...clump.getIndex()!.array)).toBe(position.count - 1);
		for (let i = 0; i < 12 * 3; i++)
			expect(position.array[i]).toBeCloseTo(tuft.getAttribute("position").array[i], 6);
		clump.computeBoundingBox();
		expect(clump.boundingBox!.min.y).toBeCloseTo(0, 6);
		expect(clump.boundingBox!.max.y).toBeCloseTo(0.3, 6);
		expect(clump.boundingBox!.max.x - clump.boundingBox!.min.x).toBeGreaterThan(0.25);
		for (let i = 12; i < position.count; i++) expect(position.getY(i)).toBeLessThan(0.25);
	});

	it("de longe, um tufo só, mais largo e da mesma altura", () => {
		const wide = createClump(createTuft(), [2], 1.5);
		wide.computeBoundingBox();
		expect(wide.getAttribute("position").count).toBe(8);
		expect(wide.boundingBox!.max.x).toBeCloseTo(0.15, 6);
		expect(wide.boundingBox!.max.y).toBeCloseTo(0.3, 6);
	});
});
