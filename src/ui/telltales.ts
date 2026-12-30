import { VehicleAssistsConfig } from "../data/vehicles/types";
import { AssistSettings, StabilityLevel } from "../vehicle/assists/DriverAssists";

/** Em espera (apagada, só o contorno), acesa fixa ou piscando */
export type Light = "idle" | "on" | "blink";

/** Luzes do mostrador; `*Off` e o modo mudam o símbolo, a luz diz se ele está aceso */
export interface LampStates {
	readonly stability: Light;
	readonly stabilityMode: StabilityLevel;
	readonly traction: Light;
	readonly tractionOff: boolean;
	readonly abs: Light;
	readonly absOff: boolean;
	readonly parking: Light;
}

/** O que as luzes mostram do carro */
export interface TelltaleInput {
	settings: Readonly<AssistSettings>;
	stabilityActing: boolean;
	tractionActing: boolean;
	absActing: boolean;
	handbrake: boolean;
}

/** A luz pisca pelo menos este tempo depois de cada intervenção, para dar tempo de ver (s) */
const BLINK_HOLD = 0.6;
/** Duração do autoteste: todas as luzes acesas na partida, como nos carros reais (s) */
const BULB_CHECK_TIME = 2;

export const LAMPS_IDLE: LampStates = {
	stability: "idle",
	stabilityMode: "normal",
	traction: "idle",
	tractionOff: false,
	abs: "idle",
	absOff: false,
	parking: "idle",
};

/**
 * Lógica das luzes do mostrador: pisca o sistema que está agindo e fica fixa, com o símbolo de desligado ou do modo
 * esportivo, a do que o motorista reduziu.
 */
export default class Telltales {
	private stabilityBlink = 0;
	private tractionBlink = 0;
	private absBlink = 0;
	private check = 0;
	private lamps: LampStates = LAMPS_IDLE;

	/** Partida: acende todas por um instante */
	startBulbCheck(): void {
		this.check = BULB_CHECK_TIME;
	}

	/** Estado das luzes; devolve o mesmo objeto enquanto nada muda */
	update(input: Readonly<TelltaleInput>, dt: number): LampStates {
		this.check = Math.max(0, this.check - dt);
		this.stabilityBlink = input.stabilityActing ? BLINK_HOLD : this.stabilityBlink - dt;
		this.tractionBlink = input.tractionActing ? BLINK_HOLD : this.tractionBlink - dt;
		this.absBlink = input.absActing ? BLINK_HOLD : this.absBlink - dt;

		const { stability: stabilityMode, traction: tractionOn, abs: absOn } = input.settings;
		const stability = this.light(this.stabilityBlink > 0 && stabilityMode !== "off", stabilityMode !== "normal");
		const traction = this.light(this.tractionBlink > 0 && tractionOn, !tractionOn);
		const abs = this.light(this.absBlink > 0 && absOn, !absOn);
		const parking = this.light(false, input.handbrake);
		const now = this.lamps;
		if (
			stability !== now.stability ||
			stabilityMode !== now.stabilityMode ||
			traction !== now.traction ||
			tractionOn === now.tractionOff ||
			abs !== now.abs ||
			absOn === now.absOff ||
			parking !== now.parking
		) {
			this.lamps = {
				stability,
				stabilityMode,
				traction,
				tractionOff: !tractionOn,
				abs,
				absOff: !absOn,
				parking,
			};
		}
		return this.lamps;
	}

	private light(acting: boolean, steady: boolean): Light {
		if (this.check > 0) return "on";
		if (acting) return "blink";
		return steady ? "on" : "idle";
	}
}

/** Texto curto da escolha feita, com os nomes que o carro real usa */
export function describeAssists(config: Readonly<VehicleAssistsConfig>, change: Partial<AssistSettings>): string {
	const parts: string[] = [];
	if (change.stability === "off") parts.push(`${config.stabilityName} desligado`);
	else if (change.stability === "sport") parts.push(`${config.stabilityName}: modo ${config.stability.sport.label}`);
	else if (change.stability === "normal") parts.push(`${config.stabilityName} ligado`);
	if (change.traction !== undefined) parts.push(`Controle de tração ${change.traction ? "ligado" : "desligado"}`);
	if (change.abs !== undefined) parts.push(`ABS ${change.abs ? "ligado" : "desligado"}`);
	return parts.join(" · ");
}
