import { describe, expect, it } from "vitest";
import {
	cellIndex,
	createGlobalPosition,
	GlobalPosition,
	normalize,
	segmentIndex,
	toGlobal,
	toLocal,
} from "../../src/core/coordinates";

const at = (sectorX: number, x: number, sectorZ = 0, z = 0, y = 0): GlobalPosition => ({ sectorX, sectorZ, x, y, z });

describe("coordenadas globais", () => {
	it("atravessa setores nos dois sentidos", () => {
		const origin = at(0, 3584, 0, 512);
		const ahead = toGlobal(origin, { x: 700, y: 3, z: -600 }, createGlobalPosition());
		expect(ahead).toEqual(at(1, 188, -1, 4008, 3));
		expect(toLocal(origin, ahead, { x: 0, y: 0, z: 0 })).toEqual({ x: 700, y: 3, z: -600 });
	});

	it("fica sempre em [0, 4096), mesmo com um negativo minúsculo", () => {
		expect(normalize(at(0, -1e-20))).toEqual(at(0, 0));
		expect(normalize(at(0, 4096))).toEqual(at(1, 0));
		expect(normalize(at(0, -4096, 0, 9000))).toEqual(at(-1, 0, 2, 808));
	});

	it("a precisão perto do carro não muda a 10 mil quilômetros do começo", () => {
		const near = { x: 123.456789, y: 1.5, z: -321.987654 };
		for (const sector of [0, 2441]) {
			const origin = at(sector, 1536, -sector, 2048);
			const back = toLocal(origin, toGlobal(origin, near, createGlobalPosition()), { x: 0, y: 0, z: 0 });
			expect(Math.abs(back.x - near.x)).toBeLessThan(1e-12);
			expect(Math.abs(back.z - near.z)).toBeLessThan(1e-12);
		}
	});

	it("trocar a origem em passos de 512 m não muda o lugar", () => {
		const position = at(3, 100.25, -2, 4000.75, 12);
		const [a, b] = [at(2, 3584, -2, 3584), at(3, 0, -1, 0)];
		const [localA, localB] = [a, b].map((origin) => toLocal(origin, position, { x: 0, y: 0, z: 0 }));
		expect(localA.x - localB.x).toBe(512);
		expect(localA.z - localB.z).toBe(512);
		expect(toGlobal(b, localB, createGlobalPosition())).toEqual(toGlobal(a, localA, createGlobalPosition()));
	});

	it("células e trechos são contínuos através do zero", () => {
		expect([at(-1, 4095.9), at(0, 0), at(0, 4095.9), at(1, 0)].map((p) => cellIndex(p.sectorX, p.x))).toEqual([
			-1, 0, 31, 32,
		]);
		expect([0, 255.9, 256, -0.1].map(segmentIndex)).toEqual([0, 0, 1, -1]);
	});
});
