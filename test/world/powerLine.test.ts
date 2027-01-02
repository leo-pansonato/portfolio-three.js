import { describe, expect, it } from "vitest";
import { COUNTRY_ROAD } from "../../src/data/world/roads";
import RoadWorld from "../../src/world/RoadWorld";
import { hasPole, POLE_OFFSET, POLE_ROWS, WIRES } from "../../src/world/structures/powerLine";
import { buildStructures } from "../../src/world/structures/structureMesh";

const world = new RoadWorld(7, { add: () => {}, remove: () => {} }, COUNTRY_ROAD);
const { path, structures, shape } = world;
const site = { path, structures, halfWidth: shape.halfWidth, paved: 5 };
const build = (from: number, to: number) => {
	path.extendRows(to + 64);
	return buildStructures(site, from, to, { x: 0, z: 0 });
};

describe("rede elétrica ao lado da via", () => {
	it("some nas pontes e nos túneis e volta depois", () => {
		for (const kind of ["bridge", "tunnel"] as const) {
			const { from, to } = structures.next(kind, 0);
			for (let row = from - 4; row <= to + 4; row++) expect(hasPole(structures, row)).toBe(false);
			const after = Math.ceil((to + 20) / POLE_ROWS) * POLE_ROWS;
			expect(hasPole(structures, after)).toBe(true);
		}
	});

	it("os fios continuam de um trecho da via para o outro, sempre acima da pista", () => {
		const [a, b] = [build(401, 529), build(529, 657)];
		const whole = build(401, 657);
		expect([...a.wires, ...b.wires]).toEqual([...whole.wires]);
		expect(whole.wires.length).toBeGreaterThan(0);
		// cada reta começa onde a anterior do mesmo fio acabou
		const { wires } = whole;
		const perSpan = wires.length / 6 / WIRES.length;
		expect(perSpan % 1).toBe(0);
		for (let i = 0; i + 9 < wires.length; i += 6) {
			const row = path.rowAt(wires[i]);
			expect(wires[i + 1] - path.height(Math.round(row))).toBeGreaterThan(7);
		}
	});

	it("cada poste tem corpo, fora do acostamento", () => {
		const row = 420;
		expect(hasPole(structures, row)).toBe(true);
		const { boxes } = build(row - 2, row + 2);
		const [x, z] = path.axis.subarray(4 * row, 4 * row + 2);
		const pole = boxes.find(({ halfExtents }) => halfExtents.y > 4);
		expect(pole).toBeDefined();
		const away = Math.hypot(pole!.position.x - x, pole!.position.z - z);
		expect(away).toBeCloseTo(shape.halfWidth + 2.5 + POLE_OFFSET, 2);
	});
});
