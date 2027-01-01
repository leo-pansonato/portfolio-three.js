import { useEffect, useRef, useState } from "react";

import type { PadInput } from "../../../input/InputManager";
import { PAD, PAD_AXIS_COUNT, PAD_BUTTON_COUNT, PadLayout } from "../../../input/padLayout";
import { chosenSource, restingAxes } from "../../../input/PadReader";
import type SettingsStore from "../../../settings/SettingsStore";
import PadGlyph, { StickGlyph } from "../../prompts/PadGlyph";
import { SkewButton } from "../controls";

/** Depois deste tempo sem resposta, o controle não tem o botão pedido (s) */
const SKIP_AFTER = 8;

interface Step {
	text: string;
	/** Posição em `PadLayout.buttons` ou em `PadLayout.axes` */
	button?: number;
	axis?: number;
}

const BUTTON_STEPS: readonly (readonly [number, string])[] = [
	[PAD.south, "Aperte o botão de baixo, entre os quatro da direita"],
	[PAD.east, "Aperte o botão da direita"],
	[PAD.west, "Aperte o botão da esquerda"],
	[PAD.north, "Aperte o botão de cima"],
	[PAD.r2, "Aperte o gatilho direito até o fim"],
	[PAD.l2, "Aperte o gatilho esquerdo até o fim"],
	[PAD.r1, "Aperte o botão acima do gatilho direito"],
	[PAD.l1, "Aperte o botão acima do gatilho esquerdo"],
	[PAD.up, "Aperte o direcional para cima"],
	[PAD.down, "Aperte o direcional para baixo"],
	[PAD.left, "Aperte o direcional para a esquerda"],
	[PAD.right, "Aperte o direcional para a direita"],
	[PAD.start, "Aperte o botão de pausa (Start, Options ou Menu)"],
	[PAD.select, "Aperte o botão do outro lado (Select, Share ou View)"],
	[PAD.l3, "Aperte o analógico esquerdo para dentro"],
	[PAD.r3, "Aperte o analógico direito para dentro"],
];

const STEPS: readonly Step[] = [
	...BUTTON_STEPS.map(([button, text]) => ({ button, text })),
	{ axis: 0, text: "Empurre o analógico esquerdo para a direita" },
	{ axis: 1, text: "Puxe o analógico esquerdo para baixo" },
	{ axis: 2, text: "Empurre o analógico direito para a direita" },
	{ axis: 3, text: "Puxe o analógico direito para baixo" },
];

interface PadSetupProps {
	settings: SettingsStore;
	input: PadInput;
	onClose(): void;
}

/** O jogador mostra onde fica cada botão de um controle que o navegador não reconhece */
export default function PadSetup({ settings, input, onClose }: PadSetupProps) {
	const [step, setStep] = useState(0);
	const [left, setLeft] = useState(SKIP_AFTER);
	const close = useRef(onClose);
	useEffect(() => {
		close.current = onClose;
	});

	useEffect(() => {
		const id = input.pad?.id;
		if (id === undefined) {
			close.current();
			return undefined;
		}
		const layout = {
			buttons: new Array<string>(PAD_BUTTON_COUNT).fill(""),
			axes: new Array<string>(PAD_AXIS_COUNT).fill(""),
		};
		let index = 0;
		/** Como o controle está solto; null até ele ser solto */
		let rest: readonly number[] | null = null;
		let released = restingAxes(input.pad!.source);
		let since = performance.now();
		let frame = 0;
		// sem isto, os botões apertados aqui mandariam no menu
		input.capturePadButton(() => {});

		const advance = (source: string) => {
			const { button, axis } = STEPS[index];
			if (button !== undefined) layout.buttons[button] = source;
			if (axis !== undefined) layout.axes[axis] = source;
			rest = null;
			since = performance.now();
			setStep(++index);
			setLeft(SKIP_AFTER);
		};
		const save = (found: PadLayout) =>
			settings.set("pad", { layouts: { ...settings.getState().pad.layouts, [id]: found } });
		const poll = () => {
			const pad = input.pad;
			if (pad?.id !== id) {
				close.current();
				return;
			}
			frame = requestAnimationFrame(poll);
			const { source } = pad;
			if (rest === null) {
				if (chosenSource(source, released, false) !== null) return;
				if (index === STEPS.length) {
					save(layout);
					close.current();
					return;
				}
				rest = released;
			}
			const chosen = chosenSource(source, rest, STEPS[index].axis !== undefined);
			if (chosen !== null) {
				advance(chosen);
				return;
			}
			const seconds = Math.ceil(SKIP_AFTER - (performance.now() - since) / 1000);
			setLeft(seconds);
			if (seconds <= 0) advance("");
		};
		poll();
		// gatilhos em eixo só mostram o repouso depois do primeiro toque
		const settle = window.setTimeout(() => (released = restingAxes(input.pad?.source ?? { axes: [] })), 300);
		return () => {
			window.clearTimeout(settle);
			cancelAnimationFrame(frame);
			input.capturePadButton(null);
		};
	}, [input, settings]);

	const current = STEPS[Math.min(step, STEPS.length - 1)];
	return (
		<div className="menu-setup" role="status">
			<h2>Configurar botões</h2>
			<p className="menu-setup__ask">
				{current.button !== undefined ? (
					<PadGlyph button={current.button} family="generic" />
				) : (
					<StickGlyph side={current.axis! < 2 ? "L" : "R"} />
				)}
				{step < STEPS.length ? current.text : "Solte tudo"}
			</p>
			<p className="menu-lead">
				{step < STEPS.length
					? `Passo ${step + 1} de ${STEPS.length}. Se o controle não tem este, espere ${left} s.`
					: "Pronto."}
			</p>
			<SkewButton onClick={onClose}>Cancelar</SkewButton>
		</div>
	);
}
