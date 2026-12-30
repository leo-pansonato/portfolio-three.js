/** Comandos de navegação do menu, iguais para teclado e controle */
export type MenuCommand = "up" | "down" | "left" | "right" | "confirm" | "back" | "previousTab" | "nextTab";

/** Botões do mapeamento padrão do Gamepad API */
const BUTTONS: readonly (readonly [number, MenuCommand])[] = [
	[0, "confirm"],
	[1, "back"],
	[4, "previousTab"],
	[5, "nextTab"],
	[12, "up"],
	[13, "down"],
	[14, "left"],
	[15, "right"],
];
const STICK_THRESHOLD = 0.55;
/** Direção segurada: espera antes de repetir e intervalo entre repetições (ms) */
const REPEAT_DELAY = 380;
const REPEAT_INTERVAL = 95;

/** Transforma botões e analógico esquerdo em comandos de menu, com repetição para as direções seguradas */
export default class GamepadMenuReader {
	private held: MenuCommand | null = null;
	private repeatAt = 0;

	/** O que já estiver apertado precisa ser solto antes de valer */
	private armed = false;

	reset(): void {
		this.held = null;
		this.armed = false;
	}

	update(gamepad: Gamepad, now: number, emit: (command: MenuCommand) => void): void {
		const command = this.pressed(gamepad);
		if (!this.armed) {
			this.armed = command === null;
			return;
		}
		if (command !== this.held) {
			this.held = command;
			this.repeatAt = now + REPEAT_DELAY;
			if (command) emit(command);
			return;
		}
		const repeats = command === "up" || command === "down" || command === "left" || command === "right";
		if (!repeats || now < this.repeatAt) return;
		this.repeatAt = now + REPEAT_INTERVAL;
		emit(command);
	}

	private pressed({ buttons, axes }: Gamepad): MenuCommand | null {
		for (const [index, command] of BUTTONS) if (buttons[index]?.pressed) return command;
		const [x = 0, y = 0] = axes;
		if (Math.max(Math.abs(x), Math.abs(y)) < STICK_THRESHOLD) return null;
		if (Math.abs(x) > Math.abs(y)) return x < 0 ? "left" : "right";
		return y < 0 ? "up" : "down";
	}
}
