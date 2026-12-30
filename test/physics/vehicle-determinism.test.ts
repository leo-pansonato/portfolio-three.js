import { describe, expect, it, vi } from "vitest";
import { createRapierSim } from "../support/rapierSim";
import { DriveInput, idleInput } from "../support/sim";

vi.mock("../../src/loaders/ModelLoader", () => ({
	default: class {
		async loadModel(): Promise<null> {
			return null;
		}
		clearCache(): void {}
	},
}));

/** Comandos e duração de cada trecho (passos de física) */
const SCRIPT: Array<[Partial<DriveInput>, number]> = [
	[{}, 90],
	[{ throttle: true }, 210],
	[{ throttle: true, right: true }, 90],
	[{ throttle: true, left: true, boost: true }, 30],
	[{ brake: true }, 90],
	[{ handbrake: true, right: true }, 30],
	[{}, 30],
];
const STEPS = SCRIPT.reduce((sum, [, steps]) => sum + steps, 0);

function inputAt(step: number): Partial<DriveInput> {
	for (const [input, steps] of SCRIPT) {
		if (step < steps) return input;
		step -= steps;
	}
	return {};
}

/** Posição (m), rotação e velocidades linear (m/s) e angular (rad/s) do chassi a cada passo, num mundo novo */
async function trajectory(vehicleId: string, frameDt: number): Promise<number[][]> {
	const sim = await createRapierSim(vehicleId);
	const body = sim.player.physics.chassisBody;
	const poses: number[][] = [];
	// roda depois do controle: os comandos trocam por passo, e não por quadro
	sim.physicsWorld.addPreStepCallback(() => {
		const p = body.getPosition({ x: 0, y: 0, z: 0 });
		const q = body.getRotation({ x: 0, y: 0, z: 0, w: 1 });
		const v = body.getLinearVelocity({ x: 0, y: 0, z: 0 });
		const w = body.getAngularVelocity({ x: 0, y: 0, z: 0 });
		poses.push([p.x, p.y, p.z, q.x, q.y, q.z, q.w, v.x, v.y, v.z, w.x, w.y, w.z]);
		Object.assign(sim.input, idleInput(), inputAt(poses.length));
	});
	while (poses.length < STEPS) sim.frame(frameDt);
	return poses.slice(0, STEPS);
}

/** Mesmos comandos por passo, mesma trajetória bit a bit, em qualquer taxa de quadros */
describe.each(["bmw_f82", "mercedes_g63"])("determinismo (%s)", (vehicleId) => {
	it("repete a trajetória exatamente em mundos novos a 30, 60 e 144 FPS", async () => {
		const reference = await trajectory(vehicleId, 1 / 60);
		const [start, end] = [reference[0], reference[STEPS - 1]];
		expect(Math.hypot(end[0] - start[0], end[2] - start[2])).toBeGreaterThan(30);

		expect(await trajectory(vehicleId, 1 / 30)).toEqual(reference);
		expect(await trajectory(vehicleId, 1 / 144)).toEqual(reference);
	});
});
