import { describe, expect, it } from "vitest";
import { getVehicleDefinition } from "../../src/data/vehicles";
import { TransmissionMode } from "../../src/vehicle/GearSelector";
import { createVehicleRig } from "../support/vehicleRig";

describe.each(["bmw_f82", "mercedes_g63"])("semiautomático no carro inteiro (%s)", (id) => {
	const definition = getVehicleDefinition(id)!;
	const { upshiftRpm, revLimitRpm, idleRpm } = definition.powertrain;

	/** Tempo de 0 a 160 km/h (s); no semiautomático, o motorista sobe no giro de troca */
	async function sprint(mode: TransmissionMode): Promise<number> {
		const rig = await createVehicleRig(definition, 1 / 60, 3000);
		const { gears } = rig.control.powertrain;
		gears.mode = mode;
		rig.steps(60);
		rig.input.throttle = true;
		let steps = 0;
		while (rig.snapshot().hudSpeed < 160 && steps < 1800) {
			if (mode === "manual" && rig.state.shiftTimeRemaining === 0 && rig.state.engineRpm >= upshiftRpm - 50)
				gears.request(1);
			rig.steps(1);
			steps++;
		}
		expect(gears.refusals).toBe(0);
		rig.dispose();
		return steps / 60;
	}

	it("trocando no giro certo, acelera como o automático", async () => {
		const [manual, automatic] = await Promise.all([sprint("manual"), sprint("automatic")]);
		expect(Math.abs(manual / automatic - 1)).toBeLessThan(0.05);
	});

	it("sem trocar, fica na 1ª no corte de giro; freando da 4ª, chega parado na 1ª com o motor vivo", async () => {
		const rig = await createVehicleRig(definition, 1 / 60, 3000);
		const { gears } = rig.control.powertrain;
		gears.mode = "manual";
		rig.steps(60);
		rig.input.throttle = true;
		let highest = 0;
		rig.steps(480, () => (highest = Math.max(highest, rig.state.engineRpm)));
		expect(rig.state.gear).toBe(1);
		expect(highest).toBeLessThan(revLimitRpm * 1.02);
		expect(rig.state.engineRpm).toBeGreaterThan(revLimitRpm - 300);

		for (let i = 0; i < 3; i++) gears.request(1);
		rig.steps(120);
		expect(rig.state.gear).toBe(4);
		Object.assign(rig.input, { throttle: false, handbrake: true });
		let lowest = Infinity;
		rig.steps(480, () => (lowest = Math.min(lowest, rig.state.engineRpm)));
		expect(rig.state.gear).toBe(1);
		expect(lowest).toBeGreaterThan(idleRpm * 0.8);
		rig.dispose();
	});
});
