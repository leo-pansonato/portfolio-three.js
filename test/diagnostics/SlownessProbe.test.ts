import { describe, expect, it } from "vitest";
import SlownessProbe, { ProbeCut } from "../../src/diagnostics/SlownessProbe";

describe("SlownessProbe", () => {
	it("desliga uma parte por vez, mede cada passo e religa tudo no fim", () => {
		const cuts: (ProbeCut | null)[] = [];
		const probe = new SlownessProbe((cut) => cuts.push(cut));
		probe.start();
		let time = 0;
		// só sem as sombras o aparelho imaginário dá conta
		for (; probe.running && time < 90; time += probe.cut === "sombras" ? 1 / 60 : 1 / 30)
			probe.update(probe.cut === "sombras" ? 1 / 60 : 1 / 30, 0.004);
		expect(time).toBeLessThan(60);
		expect(cuts).toEqual(["som", "painel", "resolução", "sombras", "carro", null, "física", "desenho", null]);
		const fast = probe.results.filter(({ frame }) => frame < 20);
		expect(fast.map(({ label }) => label)).toEqual(["Sem sombras"]);
		expect(probe.results).toHaveLength(11);
	});

	it("interrompido no meio, religa o que estava desligado e guarda o que mediu", () => {
		const cuts: (ProbeCut | null)[] = [];
		const probe = new SlownessProbe((cut) => cuts.push(cut));
		probe.start();
		while (probe.cut !== "som") probe.update(1 / 60, 0.004);
		probe.stop();
		expect(cuts).toEqual(["som", null]);
		expect(probe.results).toHaveLength(2);
		expect(probe.progress).toBeNull();
	});
});
