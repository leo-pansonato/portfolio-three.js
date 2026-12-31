import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { impactSound, parseImpactBank, scrapeSound } from "../../src/audio/bodyContact";
import { impactIntensityFromImpulse } from "../../src/audio/ContactImpactDetector";

const manifest = () => JSON.parse(readFileSync("public/audio/impacts/body.json", "utf8")) as unknown;

/** Impulso que para um carro (N·s) */
const stop = (massKg: number, speedKmh: number) => (massKg * speedKmh) / 3.6;
const kindAt = (impulse: number) => impactSound(impactIntensityFromImpulse(impulse)).kind;
const scrape = (impulse: number, slide: number) =>
	scrapeSound({ impulse, slide }, { rub: 0, gouge: 0, rate: 1, cutoff: 0 });

describe("sons da lataria", () => {
	it("o banco publicado é válido, sem trechos sobrepostos e com variações de cada batida", () => {
		const bank = parseImpactBank(manifest());
		const spans = [...Object.values(bank.impacts).flat(), ...Object.values(bank.scrapes)];
		for (const variations of Object.values(bank.impacts)) expect(variations.length).toBeGreaterThanOrEqual(5);
		for (let i = 1; i < spans.length; i++) expect(spans[i].start).toBeGreaterThan(spans[i - 1].end);
	});

	it("banco incompleto é recusado", () => {
		const bank = parseImpactBank(manifest());
		expect(() => parseImpactBank(null)).toThrow();
		expect(() => parseImpactBank({ ...bank, impacts: { ...bank.impacts, wreck: [] } })).toThrow();
		expect(() => parseImpactBank({ ...bank, scrapes: { rub: bank.scrapes.rub } })).toThrow();
	});

	it("caixa leve e toque de estacionamento soam como encostada; muro a 40 km/h, como colisão", () => {
		expect(kindAt(118)).toBe("bump");
		expect(kindAt(stop(1550, 5))).toBe("bump");
		expect(kindAt(stop(1550, 15))).toBe("crash");
		expect(kindAt(stop(1550, 40))).toBe("wreck");
		expect(kindAt(stop(2500, 40))).toBe("wreck");
	});

	it("dentro de cada som, mais força soa mais alto", () => {
		for (const [weak, strong] of [
			[0.3, 0.8],
			[0.84, 0.91],
			[0.93, 1],
		]) {
			expect(impactSound(strong).kind).toBe(impactSound(weak).kind);
			expect(impactSound(strong).gain).toBeGreaterThan(impactSound(weak).gain);
		}
	});

	it("raspagem: sem deslizar ou sem força não soa; mais força troca o roçar pelo sulco", () => {
		expect(scrape(200, 0.2)).toMatchObject({ rub: 0, gouge: 0 });
		expect(scrape(0, 15)).toMatchObject({ rub: 0, gouge: 0 });
		const light = scrape(25, 7);
		const hard = scrape(250, 18);
		expect(light.rub).toBeGreaterThan(light.gouge);
		expect(hard.gouge).toBeGreaterThan(2 * hard.rub);
		expect(hard.gouge + hard.rub).toBeGreaterThan(2 * (light.gouge + light.rub));
		expect(hard.cutoff).toBeGreaterThan(light.cutoff);
	});

	it("raspagem não abafa a gravação: os agudos passam mesmo devagar", () => {
		expect(scrape(100, 1).cutoff).toBeGreaterThan(3000);
		expect(scrape(100, 15).cutoff).toBeGreaterThan(12000);
	});
});
