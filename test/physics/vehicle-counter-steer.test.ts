import { describe, expect, it } from "vitest";
import { getVehicleDefinition } from "../../src/data/vehicles";
import { createVehicleRig, VehicleRig } from "../support/vehicleRig";

/** Deriva do eixo traseiro (graus) */
const slide = (rig: VehicleRig) => Math.abs((rig.physics.rearTravelAngle() * 180) / Math.PI);

/** M4 sem estabilidade nem tração, a 54 km/h, com a traseira solta pelo freio de mão numa curva à esquerda */
async function startDrift(counterSteer: boolean): Promise<VehicleRig> {
	const rig = await createVehicleRig(getVehicleDefinition("bmw_f82")!);
	Object.assign(rig.assists.settings, { stability: "off", traction: false, counterSteer });
	rig.steps(30);
	rig.input.throttle = true;
	while (rig.physics.forwardSpeed() < 15) rig.steps(1);
	Object.assign(rig.input, { throttle: false, left: true });
	rig.steps(10);
	rig.input.handbrake = true;
	rig.steps(35);
	Object.assign(rig.input, { handbrake: false, left: false });
	rig.analog.throttle = 0.45;
	return rig;
}

/** Maior deriva (graus) nos próximos `seconds` */
function worst(rig: VehicleRig, seconds: number): number {
	let max = 0;
	rig.steps(seconds * 60, () => (max = Math.max(max, slide(rig))));
	return max;
}

describe("contraesterço automático", () => {
	it("largando o volante, o carro sai da derrapagem em vez de rodar", async () => {
		const without = await startDrift(false);
		// passando de 90° o carro anda de ré, e a deriva lida volta a zero
		let spun = false;
		without.steps(240, () => (spun ||= without.physics.forwardSpeed() < 0));
		expect(spun).toBe(true);
		without.dispose();

		const rig = await startDrift(true);
		expect(worst(rig, 4)).toBeLessThan(35);
		expect(slide(rig)).toBeLessThan(1);
		rig.dispose();
	});

	it("a 54 km/h com acelerador parcial, virar para dentro prolonga o drift sem rodar", async () => {
		const drift = async (left: boolean) => {
			const rig = await startDrift(true);
			rig.input.left = left;
			let [seconds, max] = [0, 0];
			rig.steps(300, () => {
				seconds += slide(rig) > 12 ? 1 / 60 : 0;
				max = Math.max(max, slide(rig));
			});
			rig.dispose();
			return { seconds, max };
		};
		const held = await drift(true);
		expect(held.seconds).toBeGreaterThan(2 * (await drift(false)).seconds);
		expect(held.max).toBeLessThan(45);
	});

	it.each(["bmw_f82", "mercedes_g63"])("sem escorregar, não muda a condução (%s)", async (id) => {
		const drive = async (counterSteer: boolean) => {
			const rig = await createVehicleRig(getVehicleDefinition(id)!);
			Object.assign(rig.assists.settings, { counterSteer });
			rig.steps(30);
			Object.assign(rig.input, { throttle: true });
			rig.steps(180);
			Object.assign(rig.input, { left: true });
			rig.steps(90);
			Object.assign(rig.input, { left: false, right: true, throttle: false });
			rig.steps(90);
			const result = rig.snapshot();
			rig.dispose();
			return result;
		};
		expect(await drive(true)).toEqual(await drive(false));
	});
});
