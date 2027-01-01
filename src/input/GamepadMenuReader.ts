import { PAD } from "./padLayout";
import type { PadState } from "./PadReader";

/** Comandos de navegação, iguais para teclado e controle; `action` e `extra` são os atalhos de cada tela */
export type MenuCommand =
	"up" | "down" | "left" | "right" | "confirm" | "back" | "action" | "extra" | "previousTab" | "nextTab";

/** Sempre estes botões, mesmo que o jogador troque os de dirigir: o menu nunca fica sem saída */
const BUTTONS: readonly (readonly [number, MenuCommand])[] = [
	[PAD.south, "confirm"],
	[PAD.east, "back"],
	[PAD.west, "action"],
	[PAD.north, "extra"],
	[PAD.l1, "previousTab"],
	[PAD.r1, "nextTab"],
	[PAD.up, "up"],
	[PAD.down, "down"],
	[PAD.left, "left"],
	[PAD.right, "right"],
];
/** Curso do analógico que vale como direção, e em que ela deixa de valer: no limite, não pisca */
const STICK_ENTER = 0.55;
const STICK_LEAVE = 0.35;
/** Direção segurada (ms): espera antes de repetir, intervalo entre repetições e a partir de quando elas aceleram */
const REPEAT_DELAY = 380;
const REPEAT_INTERVAL = 95;
const FAST_AFTER = 1100;
const FAST_INTERVAL = 40;

/** Transforma botões e analógico esquerdo em comandos de menu, com repetição para as direções seguradas */
export default class GamepadMenuReader {
	private held: MenuCommand | null = null;
	private heldSince = 0;
	private repeatAt = 0;

	/** O que já estiver apertado precisa ser solto antes de valer */
	private armed = false;

	reset(): void {
		this.held = null;
		this.armed = false;
	}

	update(pad: PadState, now: number, emit: (command: MenuCommand) => void): void {
		const command = this.pressed(pad);
		if (!this.armed) {
			this.armed = command === null;
			return;
		}
		if (command !== this.held) {
			this.held = command;
			this.heldSince = now;
			this.repeatAt = now + REPEAT_DELAY;
			if (command) emit(command);
			return;
		}
		const repeats = command === "up" || command === "down" || command === "left" || command === "right";
		if (!repeats || now < this.repeatAt) return;
		this.repeatAt = now + (now - this.heldSince > FAST_AFTER ? FAST_INTERVAL : REPEAT_INTERVAL);
		emit(command);
	}

	private pressed({ pressed, axes }: PadState): MenuCommand | null {
		for (const [index, command] of BUTTONS) if (pressed[index]) return command;
		const [x, y] = [axes[0], axes[1]];
		const threshold = this.held ? STICK_LEAVE : STICK_ENTER;
		if (Math.max(Math.abs(x), Math.abs(y)) < threshold) return null;
		if (Math.abs(x) > Math.abs(y)) return x < 0 ? "left" : "right";
		return y < 0 ? "up" : "down";
	}
}
