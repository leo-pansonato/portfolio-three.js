import { describe, expect, it } from "vitest";
import { scanDistance } from "../../src/render/VehicleView";

describe("scanDistance", () => {
	it.each(["varredura", "close-dianteiro", "close-traseiro"] as const)(
		"%s atravessa o carro sem voltar",
		(entrance) => {
			expect(scanDistance(entrance, 0, 2.6)).toBeCloseTo(2.6);
			let last = 2.6;
			let time = 0;
			for (
				let d = scanDistance(entrance, 0, 2.6);
				d !== null;
				d = scanDistance(entrance, (time += 1 / 60), 2.6)
			) {
				expect(d).toBeLessThanOrEqual(last);
				last = d;
			}
			expect(last).toBeLessThan(-2.4);
		},
	);

	it("de perto, leva mais de meio segundo para passar pela roda", () => {
		const wheel = [2.1, 0.9];
		const passes = (x: number) => {
			let time = 0;
			while (scanDistance("close-dianteiro", time, 2.65)! > x) time += 1 / 240;
			return time;
		};
		expect(passes(wheel[1]) - passes(wheel[0])).toBeGreaterThan(0.5);
	});
});
