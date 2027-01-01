import { PerspectiveCamera, Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { cabinImpulse } from "../../src/audio/CabinAcoustics";
import SoundStage, { Hearing, OPEN, SourceName } from "../../src/audio/SoundStage";
import { Viewpoint } from "../../src/camera/viewpoint";

const LENGTH = 4.6;
const UP = new Vector3(0, 1, 0);

/** O que se ouve de um ponto relativo ao carro (m, +X à frente e +Z à direita), olhando para ele */
function listen(at: [number, number, number], viewpoint: Viewpoint = "outside", heading = 0) {
	const turn = new Quaternion().setFromAxisAngle(UP, heading);
	const car = { position: new Vector3(300, 7, -120), quaternion: turn };
	const camera = new PerspectiveCamera();
	camera.position
		.set(...at)
		.applyQuaternion(turn)
		.add(car.position);
	camera.lookAt(car.position);
	const stage = new SoundStage();
	stage.update(camera, car, LENGTH, viewpoint);
	const hear = (name: SourceName): Hearing => stage.hear(name, { gain: 0, cutoff: 0, pan: 0 });
	return { stage, car, hear };
}

describe("SoundStage", () => {
	it("atrás do carro o escapamento domina, aberto; na frente, o motor", () => {
		const behind = listen([-5, 1.6, 0]);
		expect(behind.hear("exhaust").gain).toBeGreaterThan(2 * behind.hear("engine").gain);
		expect(behind.hear("exhaust").cutoff).toBe(OPEN);
		const ahead = listen([5, 1.6, 0]);
		expect(ahead.hear("engine").gain).toBeGreaterThan(2 * ahead.hear("exhaust").gain);
		expect(ahead.hear("exhaust").cutoff).toBeLessThan(2500);
	});

	it("de lado, cada som vem da sua ponta do carro, para qualquer rumo", () => {
		for (const heading of [0, 1, 2.5, -2]) {
			const right = listen([0, 1, 4], "outside", heading);
			expect(right.hear("engine").pan).toBeGreaterThan(0.2);
			expect(right.hear("exhaust").pan).toBeLessThan(-0.3);
			const left = listen([0, 1, -4], "outside", heading);
			expect(left.hear("engine").pan).toBeLessThan(-0.2);
		}
	});

	it("longe soa mais baixo, sem sumir, e nada passa dos limites", () => {
		expect(listen([-20, 3, 0]).hear("exhaust").gain).toBeLessThan(listen([-5, 1.6, 0]).hear("exhaust").gain / 2);
		for (const at of [0.01, 1, 3, 10, 500]) {
			for (const name of ["engine", "exhaust", "frontTires", "rearTires"] as const) {
				const { gain, cutoff, pan } = listen([at, 0, at / 2]).hear(name);
				expect(gain).toBeGreaterThan(0.1);
				expect(gain).toBeLessThan(1.5);
				expect(cutoff).toBeGreaterThan(500);
				expect(Math.abs(pan)).toBeLessThan(1);
			}
		}
	});

	it("a cabine abafa tudo, o escapamento mais que o motor; no capô o motor é aberto e o vento, mais forte", () => {
		const cabin = listen([-0.3, 1, -0.36], "cabin");
		const hood = listen([1.3, 1, 0], "hood");
		const air = (stage: SoundStage) => stage.hearAir({ gain: 0, cutoff: 0, pan: 0 });
		expect(cabin.hear("exhaust").cutoff).toBeLessThan(cabin.hear("engine").cutoff);
		expect(cabin.hear("engine").cutoff).toBeLessThan(hood.hear("engine").cutoff / 3);
		expect(air(hood.stage).gain).toBeGreaterThan(air(cabin.stage).gain);
	});

	it("a batida soa do lado em que encostou", () => {
		const { stage, car } = listen([-5, 1.6, 0], "outside", 0.7);
		const side = (z: number) => new Vector3(0, 0, z).applyQuaternion(car.quaternion).add(car.position);
		expect(stage.panTo(side(0.9))).toBeGreaterThan(0.1);
		expect(stage.panTo(side(-0.9))).toBeLessThan(-0.1);
	});

	it("a cabine responde com poucos milissegundos, diferente em cada ouvido", () => {
		const [left, right] = [0, 1].map((ear) => cabinImpulse(48000, ear));
		const energy = (samples: Float32Array) => samples.reduce((sum, x) => sum + x * x, 0);
		expect(left).not.toEqual(right);
		expect(energy(left.subarray(0, 60))).toBe(0);
		expect(energy(left.subarray(1920))).toBeLessThan(0.01 * energy(left));
		expect(cabinImpulse(48000, 0)).toEqual(left);
	});
});
