import { DEFAULT_INPUT_BINDINGS, InputBindings } from "../input/InputBindings";
import { BoundControl, GameSettings } from "./settings";

type Keys = InputBindings["keys"];
type ChosenKeys = GameSettings["keys"];

/** Teclas que o jogador não pode usar: abrem o menu, navegam nele ou são do navegador */
const RESERVED = new Set(["escape", "enter", "tab", "meta", "control", "alt", "altgraph", "dead", "unidentified"]);

const KEY_NAMES: Readonly<Record<string, string>> = {
	" ": "Espaço",
	arrowup: "↑",
	arrowdown: "↓",
	arrowleft: "←",
	arrowright: "→",
	escape: "Esc",
	shift: "Shift",
	backspace: "Backspace",
	capslock: "Caps Lock",
	delete: "Delete",
	insert: "Insert",
	pageup: "Page Up",
	pagedown: "Page Down",
	home: "Home",
	end: "End",
};

/** Teclas em vigor: a escolhida pelo jogador substitui as do padrão */
export function resolveKeys(chosen: ChosenKeys): Keys {
	const keys: Record<string, readonly string[]> = { ...DEFAULT_INPUT_BINDINGS.keys };
	for (const [control, key] of Object.entries(chosen)) keys[control] = [key];
	return keys as Keys;
}

/** @param key `KeyboardEvent.key` em minúsculas */
export function isAssignable(key: string): boolean {
	return key !== "" && !RESERVED.has(key) && !/^f\d+$/.test(key);
}

/**
 * Teclas escolhidas depois de dar `key` a um comando. Quem a usava fica com a outra tecla que tinha ou, se era a
 * única, com a que o comando largou: nenhum comando fica sem tecla.
 */
export function assignKey(chosen: ChosenKeys, control: BoundControl, key: string): ChosenKeys {
	const current = resolveKeys(chosen);
	const next: Partial<Record<BoundControl, string>> = { ...chosen, [control]: key };
	for (const other of Object.keys(current) as BoundControl[]) {
		if (other === control || !current[other].includes(key)) continue;
		next[other] = current[other].find((name) => name !== key) ?? current[control][0];
	}
	return next;
}

export function keyLabel(key: string): string {
	return KEY_NAMES[key] ?? key.toUpperCase();
}
