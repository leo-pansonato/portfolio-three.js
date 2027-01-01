/** Controle como o navegador o entrega */
export interface FakePad {
	index: number;
	id: string;
	mapping: string;
	connected: boolean;
	axes: number[];
	buttons: { pressed: boolean; value: number }[];
	vibrationActuator?: unknown;
}

export const DUALSENSE = "DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)";
export const DUALSENSE_RAW = "054c-0ce6-Wireless Controller";
export const XBOX_RAW = "045e-0b20-Xbox Wireless Controller";

export function createPad(change: Partial<FakePad> = {}): FakePad {
	return {
		index: 0,
		id: "pad",
		mapping: "standard",
		connected: true,
		axes: [0, 0, 0, 0],
		buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })),
		...change,
	};
}

/** Sem tradução do navegador: dez eixos, com gatilhos soltos em −1 e o direcional solto em 9/7 no último */
export function createRawPad(id: string): FakePad {
	return createPad({ id, mapping: "", axes: [0, 0, 0, -1, -1, 0, 0, 0, 0, 9 / 7] });
}

export function pressButton(pad: FakePad, index: number, pressed = true): void {
	pad.buttons[index] = { pressed, value: pressed ? 1 : 0 };
}
