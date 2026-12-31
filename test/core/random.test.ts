import { describe, expect, it } from "vitest";
import { random, randomInteger } from "../../src/core/random";

describe("sorteio reproduzível", () => {
	it("repete os mesmos números para sempre: mudar isto muda todos os mundos", () => {
		expect([0, 1, 2].map((n) => randomInteger(1234, 1, 10, -3, n))).toMatchInlineSnapshot(`
			[
			  2284142876,
			  681203841,
			  411823404,
			]
		`);
	});

	it("espalha por igual entre 0 e 1, em cada eixo", () => {
		const axes = [
			(k: number) => random(k, 1, 0, 0, 0),
			(k: number) => random(7, k, 0, 0, 0),
			(k: number) => random(7, 1, k - 5000, 0, 0),
			(k: number) => random(7, 1, 0, k - 5000, 0),
			(k: number) => random(7, 1, 0, 0, k),
		];
		for (const draw of axes) {
			const bins = new Array<number>(16).fill(0);
			for (let k = 0; k < 10_000; k++) bins[Math.floor(draw(k) * 16)]++;
			// qui-quadrado com 15 graus de liberdade: 37,7 é o limite de uma chance em mil
			const chi = bins.reduce((sum, count) => sum + (count - 625) ** 2 / 625, 0);
			expect(chi).toBeLessThan(37.7);
		}
	});

	it("vizinhos não se parecem", () => {
		let product = 0;
		for (let i = 0; i < 100; i++) {
			for (let j = 0; j < 100; j++) {
				product += (random(7, 1, i, j, 0) - 0.5) * (random(7, 1, i + 1, j, 0) + random(7, 1, i, j + 1, 0) - 1);
			}
		}
		// correlação dos vizinhos: variância de um sorteio uniforme é 1/12
		expect(Math.abs((product / 10_000) * 12)).toBeLessThan(0.05);
	});

	it("trocar as coordenadas ou o sistema dá outro número", () => {
		const values = [random(7, 1, 2, 3, 4), random(7, 1, 3, 2, 4), random(7, 2, 2, 3, 4), random(8, 1, 2, 3, 4)];
		expect(new Set(values).size).toBe(4);
	});
});
