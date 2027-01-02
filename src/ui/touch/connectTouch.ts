import type { InputAction } from "../../input/InputBindings";
import type { TouchInput } from "../../input/InputManager";
import type { TouchTarget } from "../../input/TouchDriving";

/** Folga em volta de um botão para o dedo que desliza até ele (px) */
const SLIDE_MARGIN = 10;

interface Slot {
	target: TouchTarget;
	rect: DOMRect;
}

/**
 * Leva os dedos da camada de toque à entrada. Cada elemento diz o que é em `data-touch` (ver `TouchTarget`) ou, se for
 * um botão de uma ação só, em `data-action`; `data-slide` marca os que se alcançam deslizando o dedo, e `data-release`,
 * os que só agem ao soltar: quem troca de tela deixaria o resto do toque para a tela nova.
 * @returns desfaz as ligações e solta os comandos
 */
export function connectTouch(root: HTMLElement, input: TouchInput): () => void {
	const { touch } = input;
	const controller = new AbortController();
	const { signal } = controller;
	let slots: Slot[] = [];

	const find = (x: number, y: number): TouchTarget | null => {
		for (const { target, rect } of slots) {
			const inside =
				x > rect.left - SLIDE_MARGIN &&
				x < rect.right + SLIDE_MARGIN &&
				y > rect.top - SLIDE_MARGIN &&
				y < rect.bottom + SLIDE_MARGIN;
			if (inside) return target;
		}
		return null;
	};

	const show = () => {
		for (const element of root.querySelectorAll<HTMLElement>("[data-touch]")) {
			element.toggleAttribute("data-held", touch.isHeld(element.dataset.touch as TouchTarget));
		}
		const steering = root.querySelector<HTMLElement>(".touch-steer");
		if (!steering) return;
		steering.style.setProperty("--travel", touch.travel.toFixed(3));
		steering.style.setProperty("--origin", `${touch.origin}px`);
	};

	const down = (event: PointerEvent) => {
		if (event.pointerType === "mouse") return;
		const element = (event.target as Element).closest<HTMLElement>("[data-action], [data-touch]")!;
		const { clientX: x, clientY: y, pointerId } = event;
		root.setPointerCapture(pointerId);
		if (element.dataset.action) {
			element.setAttribute("data-held", "");
			if (!("release" in element.dataset)) input.emit(element.dataset.action as InputAction);
			return;
		}
		const target = element.dataset.touch as TouchTarget;
		if (target === "steer") {
			const { left, top, width, height } = element.getBoundingClientRect();
			touch.wheelX = left + width / 2;
			touch.wheelY = top + height / 2;
			element.style.setProperty("--finger-y", `${y}px`);
		}
		slots = [...root.querySelectorAll<HTMLElement>("[data-slide]")].map((slot) => ({
			target: slot.dataset.touch as TouchTarget,
			rect: slot.getBoundingClientRect(),
		}));
		touch.down(pointerId, target, x, y);
		show();
	};

	const move = ({ pointerId, clientX: x, clientY: y }: PointerEvent) => {
		touch.move(pointerId, x, y, find(x, y));
		show();
	};

	const up = ({ type, pointerId }: PointerEvent) => {
		touch.up(pointerId);
		show();
		const buttons = [...root.querySelectorAll<HTMLElement>("[data-action][data-held]")];
		for (const button of buttons) button.removeAttribute("data-held");
		const releasing = type === "pointerup" ? buttons.find(({ dataset }) => "release" in dataset) : undefined;
		if (releasing) input.emit(releasing.dataset.action as InputAction);
	};

	// girar o aparelho move os botões para longe dos dedos
	const release = () => {
		touch.reset();
		show();
	};

	root.addEventListener("pointerdown", down, { signal });
	root.addEventListener("pointermove", move, { signal });
	// quem perde a captura também passou por aqui: o dedo saiu, ou o sistema o tomou
	for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const) {
		root.addEventListener(type, up, { signal });
	}
	// sem zoom, lupa de texto nem o mouse imitado depois do toque
	root.addEventListener("touchstart", (event) => event.preventDefault(), { passive: false, signal });
	window.addEventListener("resize", release, { signal });
	window.addEventListener("blur", release, { signal });

	return () => {
		controller.abort();
		touch.reset();
	};
}
