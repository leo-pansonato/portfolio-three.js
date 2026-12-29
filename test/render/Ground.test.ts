import { describe, expect, it } from "vitest";
import Ground from "../../src/render/Ground";

describe("Ground", () => {
	it("tem triângulos pequenos: nos grandes, a profundidade erra mais que a altura das marcas de pneu", () => {
		const { geometry } = new Ground().mesh;
		const { width, height, widthSegments, heightSegments } = geometry.parameters;
		expect(width / widthSegments).toBeLessThanOrEqual(50);
		expect(height / heightSegments).toBeLessThanOrEqual(50);
	});
});
