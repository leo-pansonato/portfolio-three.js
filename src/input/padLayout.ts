/** Botões pela posição, na ordem do mapeamento padrão da Gamepad API */
export const PAD = {
	south: 0,
	east: 1,
	west: 2,
	north: 3,
	l1: 4,
	r1: 5,
	l2: 6,
	r2: 7,
	select: 8,
	start: 9,
	l3: 10,
	r3: 11,
	up: 12,
	down: 13,
	left: 14,
	right: 15,
} as const;

export const PAD_BUTTON_COUNT = 16;
/** Analógicos esquerdo e direito: X (+1 à direita) e Y (+1 para baixo) de cada um */
export const PAD_AXIS_COUNT = 4;

/** De quem são os símbolos dos botões */
export const PAD_FAMILIES = ["xbox", "playstation", "nintendo", "generic"] as const;
export type PadFamily = (typeof PAD_FAMILIES)[number];

/**
 * De onde o navegador tira cada botão e eixo num controle fora do mapeamento padrão:
 * - `b3`: botão 3;
 * - `a4`: eixo 4 inteiro, de −1 (solto) a 1 (no fim), como alguns gatilhos;
 * - `a4~`: o mesmo ao contrário, de 1 (solto) a −1, como os pedais de alguns volantes;
 * - `a1-` e `a1+`: metade de um eixo (num analógico, `a1-` é o eixo ao contrário);
 * - `h9u`, `h9r`, `h9d` e `h9l`: direcional que chega num eixo só;
 * - vazio: o controle não tem.
 */
export interface PadLayout {
	readonly buttons: readonly string[];
	readonly axes: readonly string[];
}

const SOURCE = /^(?:b\d{1,2}|a\d{1,2}[+~-]?|h\d{1,2}[urdl]|)$/;

/** Valida um mapeamento guardado */
export function isPadLayout(value: unknown): value is PadLayout {
	const { buttons, axes } = (value ?? {}) as Partial<PadLayout>;
	const valid = (list: unknown, length: number) =>
		Array.isArray(list) &&
		list.length === length &&
		list.every((source) => typeof source === "string" && SOURCE.test(source));
	return valid(buttons, PAD_BUTTON_COUNT) && valid(axes, PAD_AXIS_COUNT);
}

const hat = (axis: number) => [`h${axis}u`, `h${axis}d`, `h${axis}l`, `h${axis}r`];
const list = (sources: string) => sources.split(" ");

/** DualShock 4 e DualSense sem tradução do navegador: quadrado, cruz, círculo, triângulo… */
const SONY_RAW: PadLayout = {
	buttons: [...list("b1 b2 b0 b3 b4 b5 a3 a4 b8 b9 b10 b11"), ...hat(9)],
	axes: list("a0 a1 a2 a5"),
};

/** Xbox por Bluetooth sem tradução: há botões vagos no meio */
const XBOX_RAW: PadLayout = {
	buttons: [...list("b0 b1 b3 b4 b6 b7 a3 a4 b10 b11 b13 b14"), ...hat(9)],
	axes: list("a0 a1 a2 a5"),
};

/** Logitech com a chave em D: como o da Sony, mas com gatilhos que são botões */
const LOGITECH_RAW: PadLayout = { ...SONY_RAW, buttons: SONY_RAW.buttons.with(6, "b6").with(7, "b7") };

/** Genéricos USB no formato do PlayStation 2, com os gatilhos embaixo ou em cima */
const USB_RAW: PadLayout = {
	buttons: [...list("b2 b1 b3 b0 b4 b5 b6 b7 b8 b9 b10 b11"), ...hat(9)],
	axes: list("a0 a1 a2 a5"),
};
const TWIN_USB_RAW: PadLayout = {
	...USB_RAW,
	buttons: [...list("b2 b1 b3 b0 b6 b7 b4 b5 b8 b9 b10 b11"), ...hat(9)],
};

const SONY = 0x054c;
const MICROSOFT = 0x045e;
const NINTENDO = 0x057e;
const LOGITECH = 0x046d;
/** Fabricante e produto dos genéricos conhecidos */
const DRAGONRISE = [0x0079, 0x0006];
const TWIN_USB = [0x0810, 0x0003];

/** Fabricante e produto no nome que o navegador dá: "… Vendor: 054c Product: 0ce6" ou "054c-0ce6-…" */
export function padIds(id: string): { vendor: number; product: number } | null {
	const match =
		/vendor:\s*([0-9a-f]{4}).*product:\s*([0-9a-f]{4})/i.exec(id) ?? /^([0-9a-f]{1,4})-([0-9a-f]{1,4})-/i.exec(id);
	return match && { vendor: parseInt(match[1], 16), product: parseInt(match[2], 16) };
}

export function padFamily(id: string): PadFamily {
	const vendor = padIds(id)?.vendor;
	if (vendor === SONY) return "playstation";
	if (vendor === NINTENDO || /nintendo|joy-con|\bswitch\b/i.test(id)) return "nintendo";
	// quem fala XInput tem os botões e as letras do Xbox, seja qual for a marca
	if (vendor === MICROSOFT || /xbox|xinput|x-box/i.test(id)) return "xbox";
	// sem números, o DualShock 4 se apresenta só como "Wireless Controller"
	if (/dualsense|dualshock|playstation|^wireless controller/i.test(id)) return "playstation";
	// outras marcas também usam "Pro Controller" no nome, mas trazem o número delas
	return vendor === undefined && /^pro controller/i.test(id) ? "nintendo" : "generic";
}

/** Mapeamento conhecido de um controle que o navegador não traduziu; null = desconhecido */
export function knownLayout(id: string): PadLayout | null {
	const { vendor, product } = padIds(id) ?? {};
	if (vendor === SONY) return SONY_RAW;
	if (vendor === MICROSOFT) return XBOX_RAW;
	if (vendor === LOGITECH && [0xc216, 0xc218, 0xc219].includes(product!)) return LOGITECH_RAW;
	if (vendor === DRAGONRISE[0] && product === DRAGONRISE[1]) return USB_RAW;
	return vendor === TWIN_USB[0] && product === TWIN_USB[1] ? TWIN_USB_RAW : null;
}

/** Nome para mostrar ao jogador */
export function padName(id: string): string {
	const product = padIds(id)?.product;
	if (product === 0x0ce6 || product === 0x0df2 || /dualsense/i.test(id)) return "Controle do PS5";
	const family = padFamily(id);
	if (family === "playstation") return "Controle do PS4";
	if (family === "xbox") return "Controle do Xbox";
	return family === "nintendo" ? "Controle da Nintendo" : "Controle";
}
