import { PadFamily, padFamily } from "./padLayout";
import type { PadState } from "./PadReader";

/** Com o que o jogador está jogando: a tela mostra as teclas, os botões ou os controles de toque */
export type InputDevice = "keys" | "pad" | "touch";

export interface DeviceState {
	/** Último dispositivo usado de propósito */
	readonly device: InputDevice;
	/** Nome do controle ligado, como o navegador o dá; null = nenhum */
	readonly padId: string | null;
	readonly padFamily: PadFamily;
	/** Sabemos qual botão é qual */
	readonly padMapped: boolean;
}

type DeviceListener = (now: DeviceState, before: DeviceState) => void;

/** Dispositivo em uso e controle ligado; só avisa quando algo muda */
export default class DeviceStore {
	private state: DeviceState;
	private listeners: DeviceListener[] = [];

	constructor(device: InputDevice = "keys") {
		this.state = { device, padId: null, padFamily: "generic", padMapped: true };
	}

	readonly getState = (): DeviceState => this.state;

	readonly subscribe = (listener: DeviceListener): (() => void) => {
		this.listeners.push(listener);
		return () => {
			this.listeners = this.listeners.filter((other) => other !== listener);
		};
	};

	use(device: InputDevice): void {
		if (device !== this.state.device) this.set({ device });
	}

	/** Chamar por quadro */
	setPad(pad: PadState | null): void {
		const padId = pad?.id ?? null;
		const padMapped = pad?.mapped ?? true;
		if (padId === this.state.padId && padMapped === this.state.padMapped) return;
		this.set({ padId, padMapped, padFamily: pad ? padFamily(pad.id) : this.state.padFamily });
	}

	private set(change: Partial<DeviceState>): void {
		const before = this.state;
		this.state = { ...before, ...change };
		for (const listener of this.listeners) listener(this.state, before);
	}
}
