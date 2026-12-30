import { AssistSettings, createAssistSettings } from "./assists/DriverAssists";
import { TransmissionMode } from "./GearSelector";

/** Escolhas do motorista para um carro: a eletrônica e o câmbio */
export interface VehicleSettings extends AssistSettings {
	transmission: TransmissionMode;
}

export function createVehicleSettings(): VehicleSettings {
	return { ...createAssistSettings(), transmission: "automatic" };
}
