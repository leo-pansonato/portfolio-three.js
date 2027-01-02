import { describe, expect, it } from "vitest";
import WindLeaves from "../../src/render/WindLeaves";

/** Anda para +X por dois segundos e conta as folhas que nasceram */
function drive(speed: number, amount = 1, floor: () => number | null = () => 3) {
	const leaves = new WindLeaves(floor);
	for (let frame = 0; frame < 120; frame++) leaves.update((frame * speed) / 60, 0, 1 / 60, amount);
	return { leaves, count: leaves.mesh.geometry.instanceCount };
}

describe("folhas que o carro levanta", () => {
	it("só voam com o carro depressa e onde há folhas no chão", () => {
		expect(drive(0).count).toBe(0);
		expect(drive(5).count).toBe(0);
		expect(drive(40, 0).count).toBe(0);
		expect(drive(40, 1, () => null).count).toBe(0);
		const { leaves, count } = drive(40);
		expect(count).toBeGreaterThan(30);
		expect(leaves.mesh.visible).toBe(true);
	});

	it("nascem no piso, atrás do carro, e param de ser desenhadas quando a última cai", () => {
		const { leaves, count } = drive(40);
		const { origin } = leaves.mesh.geometry.attributes;
		for (let i = 0; i < count; i++) {
			expect(origin.getY(i)).toBe(3);
			expect(origin.getX(i)).toBeLessThan(80);
		}
		for (let frame = 0; frame < 240; frame++) leaves.update(80, 0, 1 / 60, 1);
		expect(leaves.mesh.visible).toBe(false);
	});

	it("mudar de lugar não espalha folhas pelo caminho", () => {
		const leaves = new WindLeaves(() => 0);
		leaves.update(0, 0, 1 / 60, 1);
		leaves.update(900, 0, 1 / 60, 1);
		expect(leaves.mesh.geometry.instanceCount).toBe(0);
	});
});
