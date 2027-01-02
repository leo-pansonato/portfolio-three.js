import { describe, expect, it } from "vitest";
import AdaptiveResolution from "../../src/render/AdaptiveResolution";

/** Simula `seconds` de jogo; `frameTime` recebe a escala e o instante (s); `workTime` é o do processador (s) */
function run(
	resolution: AdaptiveResolution,
	seconds: number,
	frameTime: (scale: number, time: number) => number,
	workTime = 0.004,
): number {
	let changes = 0;
	for (let time = 0; time < seconds;) {
		const dt = frameTime(resolution.scale, time);
		time += dt;
		if (resolution.update(dt, workTime)) changes++;
	}
	return changes;
}

/** Quadro limitado pela GPU: custo proporcional aos pixels, nunca abaixo de 60 Hz */
const gpuBound = (cost: number) => (scale: number) => Math.max(1 / 60, cost * scale * scale);

describe("AdaptiveResolution", () => {
	it("não mexe quando o quadro cabe em 60 Hz, mesmo com engasgos isolados", () => {
		const resolution = new AdaptiveResolution();
		let frame = 0;
		expect(run(resolution, 60, () => (++frame % 20 === 0 ? 0.08 : 1 / 60))).toBe(0);
		expect(resolution.scale).toBe(1);
	});

	it("GPU sobrecarregada desce até caber e não fica oscilando", () => {
		const resolution = new AdaptiveResolution();
		run(resolution, 10, gpuBound(0.03));
		expect(resolution.scale).toBeLessThan(0.8);
		// tentativas de subir ficam cada vez mais raras
		expect(run(resolution, 300, gpuBound(0.03))).toBeLessThanOrEqual(12);
	});

	it("máquina muito lenta reage em segundos, não em centenas de quadros", () => {
		const resolution = new AdaptiveResolution();
		run(resolution, 11, (scale) => 0.2 * scale * scale);
		expect(resolution.scale).toBe(0.6);
	});

	it("volta à resolução cheia quando a carga passa", () => {
		const resolution = new AdaptiveResolution();
		run(resolution, 10, gpuBound(0.03));
		run(resolution, 60, gpuBound(0.008));
		expect(resolution.scale).toBe(1);
	});

	it("desfaz a redução quando o limite é a CPU ou um monitor de 30 Hz", () => {
		const limits = [
			{ frame: 1 / 30, work: 0.004 },
			{ frame: 0.026, work: 0.022 },
		];
		for (const { frame, work } of limits) {
			const resolution = new AdaptiveResolution();
			run(resolution, 15, () => frame, work);
			expect(resolution.scale).toBe(1);
			expect(run(resolution, 300, () => frame, work)).toBeLessThanOrEqual(10);
			expect(resolution.scale).toBe(1);
		}
	});

	it("celular que esquenta enquanto se mede não volta à resolução cheia", () => {
		const resolution = new AdaptiveResolution();
		// a placa de vídeo perde metade da força em 10 s, e metade do custo não depende da resolução
		const hot = (scale: number, time: number) => 0.022 * (1 + Math.min(1, time / 10)) * (0.5 + 0.5 * scale * scale);
		run(resolution, 15, hot);
		for (let i = 0; i < 30; i++) {
			run(resolution, 5, (scale) => hot(scale, 10));
			expect(resolution.scale).toBeLessThan(0.8);
		}
	});
});
