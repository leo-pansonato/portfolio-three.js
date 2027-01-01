import type { InputFrame } from "../input/InputFrame";
import DriverAssists from "./assists/DriverAssists";
import { CounterSteerSettings } from "./assists/counterSteer";
import VehicleControl from "./VehicleControl";
import VehiclePhysics from "./VehiclePhysics";

/**
 * Comandos do motorista até as rodas, uma vez por passo de física: câmbio e volante, freio quente e eletrônica.
 * @param dt passo fixo (s)
 */
export function driveStep(
	physics: VehiclePhysics,
	control: VehicleControl,
	assists: DriverAssists,
	input: Readonly<InputFrame>,
	counterSteerSettings: Readonly<CounterSteerSettings>,
	dt: number,
): void {
	const { steering, counterSteer } = assists.settings;
	control.steeringHelp = steering;
	control.counterSteer = counterSteer ? counterSteerSettings : null;
	const commands = control.step(
		input,
		physics.forwardSpeed(),
		dt,
		physics.drivenWheelSpeed(),
		physics.engineRpm(),
		physics.frontTravelAngle(),
		physics.rearTravelAngle(),
	);
	physics.fadeBrakes(commands);
	assists.step(commands, physics.telemetry, dt);
	physics.applyCommands(commands, dt);
}
