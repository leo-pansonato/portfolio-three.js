import { describe, expect, it, vi } from "vitest";
import { getVehicleDefinition } from "../../../src/data/vehicles";
import DriverAssists, { AssistSettings, createAssistSettings } from "../../../src/vehicle/assists/DriverAssists";
import VehicleControl from "../../../src/vehicle/VehicleControl";
import { createVehicleState } from "../../../src/vehicle/VehicleState";
import { createVehicleTelemetry, createWheelTelemetry } from "../../../src/vehicle/VehicleTelemetry";
import { createVehicleRig } from "../../support/vehicleRig";

vi.mock("../../../src/loaders/ModelLoader", () => ({ default: class {} }));

const DT = 1 / 60;
const VEHICLES = ["bmw_f82", "mercedes_g63"];

async function rigAt(id: string, speedKmh: number, settings: Partial<AssistSettings> = {}) {
	const rig = await createVehicleRig(getVehicleDefinition(id)!, DT, 3000);
	Object.assign(rig.assists.settings, settings);
	rig.steps(120);
	rig.input.throttle = true;
	for (let i = 0; i < 1200 && rig.snapshot().hudSpeed < speedKmh; i++) rig.steps(1);
	rig.input.throttle = false;
	return rig;
}

/** Freia a fundo até quase parar: distância desde 100 km/h (m), fração dos passos com roda travada e guinada (rad) */
async function brake(id: string, settings: Partial<AssistSettings>, steer = 0) {
	const rig = await rigAt(id, 106, settings);
	rig.input.brake = true;
	rig.analog.steer = steer;
	let distance = 0;
	let yaw = 0;
	let locked = 0;
	let acting = 0;
	let steps = 0;
	for (let i = 0; i < 600 && rig.snapshot().hudSpeed > 0.5; i++) {
		rig.steps(1);
		const { hudSpeed } = rig.snapshot();
		const telemetry = rig.physics.telemetry;
		if (hudSpeed > 100) continue;
		distance += (hudSpeed / 3.6) * DT;
		if (hudSpeed < 10) continue;
		steps++;
		yaw += telemetry.yawRate * DT;
		if (telemetry.wheels.some((wheel) => wheel.slipRatio < -0.6)) locked++;
		if (rig.assists.absActive) acting++;
	}
	rig.dispose();
	return { distance, yaw: Math.abs(yaw), locked: locked / steps, acting: acting / steps };
}

describe.each(VEHICLES)("ABS — %s", (id) => {
	it("freia de 100 km/h na distância do carro real, sem travar roda, e em menos espaço que sem ele", async () => {
		const [on, off] = await Promise.all([brake(id, { abs: true }), brake(id, { abs: false })]);

		// M4 34–36 m; G63 36 m na Auto Zeitung
		expect(on.distance).toBeGreaterThan(32);
		expect(on.distance).toBeLessThan(37.5);
		expect(on.locked).toBe(0);
		expect(on.acting).toBeGreaterThan(0.5);
		expect(off.locked).toBeGreaterThan(0.9);
		expect(off.acting).toBe(0);
		expect(off.distance).toBeGreaterThan(on.distance * 1.1);
	});

	it("mantém a direção freando a fundo com o volante virado; sem ele o carro segue reto", async () => {
		const on = await brake(id, { abs: true }, -1);
		const off = await brake(id, { abs: false }, -1);

		expect(on.yaw).toBeGreaterThan(1);
		expect(off.yaw).toBeLessThan(0.4);
	});
});

/** Maior deriva (graus) em 5 s de acelerador e volante a fundo a partir de 60 km/h */
async function powerInCorner(id: string, settings: Partial<AssistSettings>) {
	const rig = await rigAt(id, 60, settings);
	rig.input.throttle = true;
	rig.analog.steer = -1;
	let sideslip = 0;
	let acting = false;
	for (let i = 0; i < 300; i++) {
		rig.steps(1);
		const { lateralSpeed, forwardSpeed } = rig.physics.telemetry;
		sideslip = Math.max(sideslip, Math.abs(Math.atan2(lateralSpeed, forwardSpeed)) * (180 / Math.PI));
		acting ||= rig.assists.stabilityActive || rig.assists.tractionActive;
	}
	rig.dispose();
	return { sideslip, acting };
}

describe("estabilidade e tração — bmw_f82", () => {
	it("acelerando tudo em curva: DSC segura, MDM deixa escapar um pouco e desligado o carro roda", async () => {
		const [normal, sport, off] = await Promise.all([
			powerInCorner("bmw_f82", {}),
			powerInCorner("bmw_f82", { stability: "sport" }),
			powerInCorner("bmw_f82", { stability: "off", traction: false }),
		]);

		expect(normal.sideslip).toBeLessThan(7);
		expect(normal.acting).toBe(true);
		expect(sport.sideslip).toBeGreaterThan(normal.sideslip);
		expect(sport.sideslip).toBeLessThan(15);
		expect(off.sideslip).toBeGreaterThan(90);
		expect(off.acting).toBe(false);
	});

	it("a tração segura a patinagem e melhora o 0–100 km/h", async () => {
		const run = async (traction: boolean) => {
			const rig = await createVehicleRig(getVehicleDefinition("bmw_f82")!, DT, 3000);
			Object.assign(rig.assists.settings, { traction, stability: traction ? "normal" : "off" });
			rig.steps(120);
			rig.input.throttle = true;
			let time = 0;
			let spinning = 0;
			while (time < 8 && rig.snapshot().hudSpeed < 100) {
				rig.steps(1);
				time += DT;
				const { wheels, speed } = rig.physics.telemetry;
				if (speed > 2 && wheels[2].slipRatio > 0.3) spinning += DT;
			}
			rig.dispose();
			return { time, spinning };
		};
		const [on, off] = await Promise.all([run(true), run(false)]);

		expect(on.time).toBeLessThan(off.time);
		expect(on.spinning).toBeLessThan(0.3);
		expect(off.spinning).toBeGreaterThan(1);
	});

	it("não age rodando sem exigir do pneu", async () => {
		const rig = await rigAt("bmw_f82", 80);
		rig.analog.throttle = 0.3;
		rig.analog.steer = -0.25;
		let acting = 0;
		for (let i = 0; i < 240; i++) {
			rig.steps(1);
			if (rig.assists.stabilityActive || rig.assists.tractionActive || rig.assists.absActive) acting++;
		}
		rig.dispose();
		expect(acting).toBe(0);
	});

	it.each(VEHICLES)(
		"%s: volante e acelerador a fundo saindo parado ganha velocidade até o limite do pneu",
		async (id) => {
			const rig = await createVehicleRig(getVehicleDefinition(id)!, DT, 3000);
			rig.steps(120);
			rig.input.throttle = true;
			rig.analog.steer = -1;
			rig.steps(300);
			const { speed, yawRate } = rig.physics.telemetry;
			rig.dispose();
			expect(Math.abs(speed * yawRate) / 9.80665).toBeGreaterThan(0.6);
		},
	);

	it("o freio de mão continua travando as rodas de trás", async () => {
		const rig = await rigAt("bmw_f82", 60);
		rig.input.handbrake = true;
		rig.steps(30);
		const { wheels } = rig.physics.telemetry;
		expect(wheels[2].slipRatio).toBeLessThan(-0.8);
		expect(wheels[3].slipRatio).toBeLessThan(-0.8);
		rig.dispose();
	});
});

it("a estabilidade não lê o contraesterço automático como pedido do motorista", () => {
	const definition = getVehicleDefinition("bmw_f82")!;
	/** O sistema age com o carro andando reto a 72 km/h e as rodas dianteiras neste ângulo? */
	const acts = (steeringAngle: number, selfSteering: number) => {
		const { commands } = new VehicleControl(definition, createVehicleState());
		const assists = new DriverAssists(definition, createAssistSettings());
		const wheels = [0, 1, 2, 3].map(createWheelTelemetry);
		const telemetry = { ...createVehicleTelemetry(), wheels, forwardSpeed: 20, steeringAngle };
		for (let i = 0; i < 30; i++) assists.step(Object.assign(commands, { selfSteering }), telemetry, DT);
		return assists.stabilityActive;
	};
	expect(acts(-0.2, 0)).toBe(true);
	expect(acts(-0.2, -0.2)).toBe(false);
});
