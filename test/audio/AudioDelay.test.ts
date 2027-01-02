import { describe, expect, it } from "vitest";
import AudioDelay from "../../src/audio/AudioDelay";

/** Roda `seconds` de jogo a 60 quadros; `audio` diz o relógio do som em cada instante. Devolve o primeiro pedido de acerto */
function run(delay: AudioDelay, from: number, seconds: number, audio: (time: number) => number): number | null {
	for (let time = from; time < from + seconds; time += 1 / 60) if (delay.update(time, audio(time))) return time;
	return null;
}

describe("AudioDelay", () => {
	it("com o som em dia, não pede nada, mesmo com o relógio dele andando aos saltos e um pouco mais devagar", () => {
		const delay = new AudioDelay();
		const audio = (time: number) => Math.floor((time * 0.9999) / 0.02) * 0.02 - 3;
		expect(run(delay, 10, 600, audio)).toBeNull();
		expect(delay.seconds).toBeLessThan(0.05);
	});

	it("percebe o som que vai ficando para trás", () => {
		const delay = new AudioDelay();
		expect(run(delay, 0, 5, (time) => time)).toBeNull();
		const asked = run(delay, 5, 5, (time) => 5 + 0.8 * (time - 5));
		expect(asked).toBeGreaterThan(5.4);
		expect(asked).toBeLessThan(5.7);
	});

	it("depois de um engasgo, a fila continua cheia mesmo com o relógio de volta ao lugar", () => {
		const delay = new AudioDelay();
		delay.reset(0);
		run(delay, 0, 2, (time) => time);
		// parado de 2 a 2,5 s, e depois recupera tudo de uma vez: cedo demais para outro acerto
		expect(run(delay, 2, 3, (time) => (time < 2.5 ? 2 : time))).toBeNull();
		expect(delay.seconds).toBeCloseTo(0.256);
		expect(run(delay, 5, 3, (time) => time)).toBeGreaterThanOrEqual(6);
	});

	it("o acerto zera a medida e não se repete logo em seguida", () => {
		const delay = new AudioDelay();
		delay.update(0, 0);
		expect(delay.update(1, 0.5)).toBe(true);
		delay.reset(1);
		expect(delay.update(1.1, 0.5)).toBe(false);
		expect(delay.seconds).toBe(0);
	});
});
