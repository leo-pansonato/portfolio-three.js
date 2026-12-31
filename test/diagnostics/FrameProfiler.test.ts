import { describe, expect, it } from "vitest";
import FrameProfiler, { summarize } from "../../src/diagnostics/FrameProfiler";

describe("FrameProfiler", () => {
	function setup() {
		let time = 0;
		const profiler = new FrameProfiler(["a", "b"], () => time);
		const frame = (a: number, b: number, rest = 0) => {
			profiler.begin(16);
			time += a;
			profiler.lap("a");
			time += b;
			profiler.lap("b");
			time += rest;
			profiler.end();
			time += 5;
		};
		return { profiler, frame };
	}

	it("atribui a cada etapa o tempo desde a marca anterior", () => {
		const { profiler, frame } = setup();
		frame(1, 3, 2);
		frame(2, 4);
		expect([...profiler.samples("a")]).toEqual([1, 2]);
		expect([...profiler.samples("b")]).toEqual([3, 4]);
		expect([...profiler.samples("cpu")]).toEqual([6, 6]);
		expect([...profiler.samples("frame")]).toEqual([16, 16]);
	});

	it("guarda só os quadros mais novos, em ordem", () => {
		const { profiler, frame } = setup();
		for (let i = 0; i < 4000; i++) frame(i, 0);
		const samples = profiler.samples("a");
		expect(samples).toHaveLength(3600);
		expect(samples[0]).toBe(400);
		expect(samples[3599]).toBe(3999);
		expect([...profiler.samples("a", 2)]).toEqual([3998, 3999]);
		profiler.clear();
		expect(profiler.samples("a")).toHaveLength(0);
	});

	it("resume a distribuição pelo posto mais próximo", () => {
		const samples = Float32Array.from({ length: 100 }, (_, i) => 100 - i);
		expect(summarize(samples)).toEqual({ median: 50, p95: 95, p99: 99, max: 100 });
		expect(summarize(new Float32Array())).toEqual({ median: 0, p95: 0, p99: 0, max: 0 });
	});
});
