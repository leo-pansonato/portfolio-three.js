import { DEFAULT_INPUT_BINDINGS, InputBindings, PadControl } from "../input/InputBindings";
import { PAD, PAD_BUTTON_COUNT } from "../input/padLayout";
import type { GameSettings } from "./settings";

type Buttons = InputBindings["gamepadButtons"];
type ChosenButtons = GameSettings["pad"]["buttons"];

/** Pausar fica sempre no mesmo botão: é a saída de qualquer tela */
const RESERVED: number = PAD.start;
const FREE = -1;

const DEFAULT_BUTTONS = DEFAULT_INPUT_BINDINGS.gamepadButtons;

/** Jeitos prontos de dirigir: só o que muda do padrão */
export const PAD_SCHEMES: readonly { name: string; buttons: ChosenButtons }[] = [
	{ name: "Padrão", buttons: {} },
	{
		name: "Marchas em cima",
		buttons: { shiftDown: PAD.l1, shiftUp: PAD.r1, boost: PAD.east, toggleTransmission: PAD.west },
	},
];

/** Botões em vigor; um comando pode ficar sem botão */
export function resolveButtons(chosen: ChosenButtons): Buttons {
	const buttons: Partial<Record<PadControl, number>> = { ...DEFAULT_BUTTONS, ...chosen };
	for (const control of Object.keys(buttons) as PadControl[]) if (buttons[control] === FREE) delete buttons[control];
	return buttons;
}

export function isPadButton(button: unknown): button is number {
	return Number.isInteger(button) && (button as number) >= FREE && (button as number) < PAD_BUTTON_COUNT;
}

/**
 * Escolhas depois de dar `button` a um comando. Quem o usava fica com o botão que este largou.
 * @returns as mesmas escolhas, se o botão é reservado
 */
export function assignButton(chosen: ChosenButtons, control: PadControl, button: number): ChosenButtons {
	if (button === RESERVED) return chosen;
	const current = resolveButtons(chosen);
	const next: Partial<Record<PadControl, number>> = { ...chosen };
	for (const other of Object.keys(current) as PadControl[]) {
		if (other !== control && current[other] === button) next[other] = current[control] ?? FREE;
	}
	next[control] = button;
	return simplify(next);
}

/** Posição em `PAD_SCHEMES`; −1 se o jogador montou o dele */
export function findScheme(chosen: ChosenButtons): number {
	const text = JSON.stringify(sorted(chosen));
	return PAD_SCHEMES.findIndex(({ buttons }) => JSON.stringify(sorted(buttons)) === text);
}

/** Guarda só o que difere do padrão */
function simplify(chosen: ChosenButtons): ChosenButtons {
	const kept = Object.entries(chosen).filter(
		([name, button]) => button !== (DEFAULT_BUTTONS[name as PadControl] ?? FREE),
	);
	return Object.fromEntries(kept);
}

function sorted(chosen: ChosenButtons): [string, number][] {
	return Object.entries(chosen).sort(([a], [b]) => a.localeCompare(b));
}
