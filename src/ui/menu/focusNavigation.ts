import type { MenuCommand } from "../../input/GamepadMenuReader";

export type Direction = Extract<MenuCommand, "up" | "down" | "left" | "right">;

/** Retângulo na tela (px) */
export interface Box {
	readonly left: number;
	readonly right: number;
	readonly top: number;
	readonly bottom: number;
}

/** Peso do desalinhamento: preferir quem está na mesma coluna (ou linha) a quem está mais perto na diagonal */
const MISALIGNMENT = 3;

/** Vizinho na direção pedida; −1 se não houver */
export function findNeighbour(boxes: readonly Box[], from: number, direction: Direction): number {
	const vertical = direction === "up" || direction === "down";
	const sign = direction === "up" || direction === "left" ? -1 : 1;
	const origin = boxes[from];
	let best = -1;
	let bestCost = Infinity;
	boxes.forEach((box, i) => {
		if (i === from) return;
		const ahead = sign * (vertical ? centerY(box) - centerY(origin) : centerX(box) - centerX(origin));
		if (ahead < 1) return;
		const [aStart, aEnd] = vertical ? [origin.left, origin.right] : [origin.top, origin.bottom];
		const [bStart, bEnd] = vertical ? [box.left, box.right] : [box.top, box.bottom];
		const gap = Math.max(0, bStart - aEnd, aStart - bEnd);
		// para os lados, só dentro da mesma linha
		if (!vertical && gap > 0) return;
		const cost = ahead + MISALIGNMENT * gap;
		if (cost < bestCost) [best, bestCost] = [i, cost];
	});
	return best;
}

function centerX(box: Box): number {
	return (box.left + box.right) / 2;
}

function centerY(box: Box): number {
	return (box.top + box.bottom) / 2;
}

/** Leva o foco ao vizinho; devolve o elemento focado ou null */
export function moveFocus(root: HTMLElement, direction: Direction): HTMLElement | null {
	const items = [...root.querySelectorAll<HTMLElement>("[data-nav]:not(:disabled)")];
	const from = items.indexOf(document.activeElement as HTMLElement);
	const next =
		from < 0
			? items[0]
			: items[
					findNeighbour(
						items.map((item) => item.getBoundingClientRect()),
						from,
						direction,
					)
				];
	if (!next) return null;
	next.focus();
	next.scrollIntoView({ block: "nearest" });
	return next;
}

/** O passo seguinte natural, marcado com `data-next`, depois de um botão que some ao ser usado */
export function focusNext(): void {
	requestAnimationFrame(() => {
		const next = document.querySelector<HTMLElement>("[data-next]") ?? document.querySelector(".menu-continue");
		(next as HTMLElement | null)?.focus();
	});
}

/** Aperta o botão da tela que atende por este atalho */
export function pressShortcut(root: HTMLElement, command: MenuCommand): void {
	root.querySelector<HTMLElement>(`[data-shortcut="${command}"]:not(:disabled)`)?.click();
}

/** Desiste de uma confirmação pendente no botão em foco; false se não havia */
export function disarm(element: Element | null): boolean {
	if (!(element instanceof HTMLElement) || element.dataset.armed === undefined) return false;
	element.blur();
	element.focus();
	return true;
}

/** Posição do foco entre os botões de `area`, para voltar a ele depois; −1 = nenhum deles */
export function focusIndex(area: Element): number {
	return [...area.querySelectorAll("[data-nav]")].indexOf(document.activeElement!);
}

/** Ajusta o controle focado para os lados; false se ele não é ajustável */
export function adjust(element: Element | null, step: -1 | 1): boolean {
	if (element?.getAttribute("role") === "switch") {
		if ((element.getAttribute("aria-checked") === "true") !== step > 0) (element as HTMLElement).click();
		return true;
	}
	if (element instanceof HTMLInputElement && element.type === "range") {
		if (step > 0) element.stepUp();
		else element.stepDown();
		element.dispatchEvent(new Event("input", { bubbles: true }));
		return true;
	}
	const button = element?.querySelector<HTMLElement>(`[data-step="${step}"]`);
	button?.click();
	return button !== null && button !== undefined;
}
