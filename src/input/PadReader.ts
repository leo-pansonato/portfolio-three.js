import { knownLayout, PAD_AXIS_COUNT, PAD_BUTTON_COUNT, PadLayout } from "./padLayout";

/** Valor a partir do qual um eixo que faz as vezes de botão conta como apertado */
const AXIS_PRESS = 0.5;
/** Movimento do analógico esquerdo, ou do volante, que conta como uso */
const USE_TRAVEL = 0.5;
/** Parado por este tempo, o controle em uso cede a vez a outro (ms) */
const YIELD_AFTER = 3000;
/** Um direcional num eixo só, quando solto, fica além disto */
const HAT_RANGE = 1.05;
/** Movimento que conta como escolha na configuração de um controle: descarta a folga do analógico */
const CHOSEN_TRAVEL = 0.7;

/** Lê um botão ou meio eixo do controle como o navegador o entrega: 0 solto, 1 no fim */
type Source = (pad: Gamepad) => number;

const NOTHING: Source = () => 0;

/** Um controle já na ordem do mapeamento padrão */
export interface PadState {
	readonly index: number;
	readonly id: string;
	/** Sabemos qual botão é qual: pelo navegador, por um mapeamento conhecido ou pelo jogador */
	readonly mapped: boolean;
	/** O próprio objeto do navegador, para a vibração */
	source: Gamepad;
	/** 0 a 1 */
	readonly values: number[];
	readonly pressed: boolean[];
	/** Apertados no quadro anterior */
	readonly held: boolean[];
	readonly axes: number[];
	/** O jogador mexeu nele neste quadro; um eixo que repousa fora do centro não conta */
	used: boolean;
}

interface PadSlot extends PadState {
	/** Último uso (ms) e onde o analógico esquerdo estava nele */
	usedAt: number;
	readonly usedAxes: [number, number];
	readonly buttonSources: readonly Source[] | null;
	readonly axisSources: readonly Source[] | null;
}

/**
 * Lê os controles ligados e os põe todos na mesma ordem de botões. Quem dirige é o último usado; enquanto ele está em
 * movimento, um botão de outro não lhe toma a vez (volante para dirigir, controle comum para a câmera).
 */
export default class PadReader {
	/** Controle em uso neste quadro */
	active: PadState | null = null;
	/** O controle em uso sumiu neste quadro, mesmo que outro tenha assumido */
	lost = false;
	private slots: (PadSlot | null)[] = [];
	private layouts: Readonly<Record<string, PadLayout>> = {};

	/** Mapeamentos feitos pelo jogador, pelo nome do controle */
	setLayouts(layouts: Readonly<Record<string, PadLayout>>): void {
		if (layouts === this.layouts) return;
		this.layouts = layouts;
		this.slots = [];
	}

	/** Chamar uma vez por quadro */
	update(now = performance.now()): void {
		const pads = navigator.getGamepads?.() ?? [];
		let current: PadSlot | null = null;
		let other: PadSlot | null = null;
		let first: PadSlot | null = null;
		for (let i = 0; i < Math.max(pads.length, this.slots.length); i++) {
			const pad = pads[i];
			if (!pad || pad.connected === false) {
				this.slots[i] = null;
				continue;
			}
			const slot = this.read(pad, i, now);
			first ??= slot;
			if (this.active?.index === i && this.active.id === slot.id) current = slot;
			else if (slot.used) other ??= slot;
		}
		this.lost = this.active !== null && current === null;
		const yields = !current || now - current.usedAt > YIELD_AFTER;
		this.active = (yields ? other : null) ?? current ?? first;
	}

	/** Primeiro controle, além do em uso, que sabemos ler por inteiro */
	otherMapped(): PadState | null {
		for (const slot of this.slots) if (slot?.mapped && slot !== this.active) return slot;
		return null;
	}

	private read(pad: Gamepad, index: number, now: number): PadSlot {
		let slot = this.slots[index];
		if (!slot || slot.id !== pad.id) slot = this.slots[index] = this.createSlot(pad, index);
		slot.source = pad;
		for (let i = 0; i < PAD_BUTTON_COUNT; i++) {
			slot.held[i] = slot.pressed[i];
			if (slot.buttonSources) {
				slot.values[i] = slot.buttonSources[i](pad);
				slot.pressed[i] = slot.values[i] >= AXIS_PRESS;
			} else {
				const button = pad.buttons[i];
				slot.pressed[i] = button?.pressed ?? false;
				slot.values[i] = button ? button.value : 0;
			}
		}
		for (let i = 0; i < PAD_AXIS_COUNT; i++) {
			slot.axes[i] = slot.axisSources ? slot.axisSources[i](pad) : (pad.axes[i] ?? 0);
		}
		slot.used = hasNewPress(slot);
		for (let i = 0; i < slot.usedAxes.length; i++) {
			if (Math.abs(slot.axes[i] - slot.usedAxes[i]) <= USE_TRAVEL) continue;
			slot.usedAxes[i] = slot.axes[i];
			slot.used = true;
		}
		if (slot.used) slot.usedAt = now;
		return slot;
	}

	private createSlot(pad: Gamepad, index: number): PadSlot {
		const layout = this.layouts[pad.id] ?? (pad.mapping === "standard" ? null : knownLayout(pad.id));
		const axisSources = layout && layout.axes.map(createAxis);
		const axisNow = (i: number) => (axisSources ? axisSources[i](pad) : (pad.axes[i] ?? 0));
		return {
			index,
			id: pad.id,
			mapped: pad.mapping === "standard" || layout !== null,
			source: pad,
			values: new Array<number>(PAD_BUTTON_COUNT).fill(0),
			pressed: new Array<boolean>(PAD_BUTTON_COUNT).fill(false),
			held: new Array<boolean>(PAD_BUTTON_COUNT).fill(false),
			axes: new Array<number>(PAD_AXIS_COUNT).fill(0),
			buttonSources: layout && layout.buttons.map(createSource),
			axisSources,
			used: false,
			usedAt: -Infinity,
			usedAxes: [axisNow(0), axisNow(1)],
		};
	}
}

function hasNewPress({ pressed, held }: PadState): boolean {
	for (let i = 0; i < pressed.length; i++) if (pressed[i] && !held[i]) return true;
	return false;
}

/** Eixo inteiro de analógico, de −1 a 1 */
function createAxis(text: string): Source {
	if (!text) return NOTHING;
	const index = Number(/\d+/.exec(text)![0]);
	const sign = text.endsWith("-") ? -1 : 1;
	return ({ axes }) => sign * (axes[index] ?? 0);
}

function createSource(text: string): Source {
	if (!text) return NOTHING;
	const index = Number(/\d+/.exec(text)![0]);
	if (text[0] === "b") {
		return ({ buttons }) => {
			const button = buttons[index];
			return button ? Math.max(button.value, button.pressed ? 1 : 0) : 0;
		};
	}
	const end = text[text.length - 1];
	if (text[0] === "h") {
		const side = "urdl".indexOf(end);
		return ({ axes }) => (isHatOn(axes[index] ?? 0, side) ? 1 : 0);
	}
	if (end === "+") return ({ axes }) => Math.max(0, axes[index] ?? 0);
	if (end === "-") return ({ axes }) => Math.max(0, -(axes[index] ?? 0));
	// antes do primeiro toque, o navegador entrega 0, que seria meio curso
	const sign = end === "~" ? -1 : 1;
	let touched = false;
	return ({ axes }) => {
		const value = axes[index] ?? 0;
		touched ||= value !== 0;
		return touched ? (sign * value + 1) / 2 : 0;
	};
}

/**
 * Direcional num eixo só: oito posições de −1 (para cima) a 1, no sentido horário; solto, passa de 1 ou fica em 0
 * @param side 0 cima, 1 direita, 2 baixo, 3 esquerda
 */
function isHatOn(value: number, side: number): boolean {
	if (value === 0 || Math.abs(value) > HAT_RANGE) return false;
	const sector = Math.round((value + 1) * 3.5);
	const distance = Math.abs(sector - side * 2);
	return Math.min(distance, 8 - distance) <= 1;
}

/** Retrato de um controle em repouso, para saber o que o jogador mexeu */
export function restingAxes(pad: Pick<Gamepad, "axes">): readonly number[] {
	return [...pad.axes];
}

/** Um gatilho em eixo vale 0 até o primeiro toque, e então salta para o repouso de verdade, numa das pontas */
export function revealRest(
	{ axes }: Pick<Gamepad, "axes">,
	before: readonly number[],
	rest: readonly number[],
): readonly number[] {
	const jumped = (value: number, i: number) => rest[i] === 0 && before[i] === 0 && Math.abs(value) > 0.9;
	return axes.some(jumped) ? axes.map((value, i) => (jumped(value, i) ? Math.sign(value) : rest[i])) : rest;
}

/** O que o jogador apertou ou moveu desde o repouso, no formato de `PadLayout`; null = nada ainda */
export function chosenSource(pad: Gamepad, rest: readonly number[], axis: boolean): string | null {
	if (axis) {
		const index = pad.axes.findIndex((value, i) => Math.abs(value - (rest[i] ?? 0)) > CHOSEN_TRAVEL);
		return index < 0 ? null : `a${index}${pad.axes[index] < (rest[index] ?? 0) ? "-" : ""}`;
	}
	// um gatilho que chega como botão e como eixo vale pelo eixo, que tem curso
	for (let i = 0; i < pad.axes.length; i++) {
		const [value, start] = [pad.axes[i], rest[i] ?? 0];
		// um direcional solto fica fora da faixa dos eixos
		if (Math.abs(start) > HAT_RANGE && Math.abs(value) <= HAT_RANGE) {
			const sector = Math.round((value + 1) * 3.5);
			// na diagonal, espera o jogador acertar
			return sector % 2 ? null : `h${i}${"urdl"[sector / 2]}`;
		}
		if (Math.abs(value - start) <= CHOSEN_TRAVEL) continue;
		if (Math.abs(start) > CHOSEN_TRAVEL) return start < 0 ? `a${i}` : `a${i}~`;
		return `a${i}${value > start ? "+" : "-"}`;
	}
	const button = pad.buttons.findIndex(({ pressed }) => pressed);
	return button < 0 ? null : `b${button}`;
}
