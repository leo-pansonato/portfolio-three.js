import { useEffect, useRef, useState } from "react";

import type { PadInput } from "../../../input/InputManager";
import { PAD, PAD_AXIS_COUNT, PAD_BUTTON_COUNT, PadLayout } from "../../../input/padLayout";
import { chosenSource, restingAxes } from "../../../input/PadReader";
import type SettingsStore from "../../../settings/SettingsStore";
import PadGlyph, { StickGlyph } from "../../prompts/PadGlyph";
import { SkewButton } from "../controls";

/** Depois deste tempo sem resposta, o controle não tem o botão pedido (s) */
const SKIP_AFTER = 8;
/** O que não volta ao repouso neste tempo é o repouso de verdade (s) */
const RELEASE_WAIT = 2;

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

/** Sem o botão de confirmar e a direção, guardar só deixaria o controle mudo */
function isUsable({ buttons, axes }: PadLayout): boolean {
	return buttons[PAD.south] !== "" && axes[0] !== "";
}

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
	const root = useRef<HTMLDivElement>(null);
	useEffect(() => {
		close.current = onClose;
	});

	useEffect(() => root.current!.querySelector("button")!.focus(), []);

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
		/** Os eixos com tudo solto */
		let rest = restingAxes(input.pad!.source);
		/** Esperando o jogador soltar o que mostrou */
		let releasing = true;
		/** Gatilho que apareceu como botão: espera para ver se também chega num eixo, que tem curso */
		let digital: string | null = null;
		let since = performance.now();
		let frame = 0;
		// sem isto, os botões apertados aqui mandariam no menu
		input.capturePadButton(() => {});

		const advance = (source: string) => {
			const { button, axis } = STEPS[index];
			if (button !== undefined) layout.buttons[button] = source;
			if (axis !== undefined) layout.axes[axis] = source;
			releasing = true;
			digital = null;
			since = performance.now();
			setStep(++index);
			setLeft(SKIP_AFTER);
		};
		const finish = () => {
			if (isUsable(layout))
				settings.set("pad", { layouts: { ...settings.getState().pad.layouts, [id]: layout } });
			close.current();
		};
		const poll = () => {
			const pad = input.pad;
			if (pad?.id !== id) {
				close.current();
				return;
			}
			frame = requestAnimationFrame(poll);
			const { source } = pad;
			const waited = (performance.now() - since) / 1000;
			// o primeiro passo é sempre um botão: nele os eixos mostram onde repousam, o que alguns só fazem no primeiro toque
			if (index === 0) rest = restingAxes(source);
			if (releasing) {
				if (waited > RELEASE_WAIT) rest = restingAxes(source);
				else if (chosenSource(source, rest, false) !== null) return;
				releasing = false;
				if (index === STEPS.length) {
					cancelAnimationFrame(frame);
					finish();
					return;
				}
			}
			const { button, axis } = STEPS[index];
			const chosen = chosenSource(source, rest, axis !== undefined);
			if (chosen?.startsWith("b") && (button === PAD.l2 || button === PAD.r2)) {
				digital = chosen;
				return;
			}
			const seconds = Math.ceil(SKIP_AFTER - waited);
			setLeft(seconds);
			if (chosen !== null || digital !== null) advance(chosen ?? digital!);
			else if (seconds <= 0) advance("");
		};
		poll();
		return () => {
			cancelAnimationFrame(frame);
			input.capturePadButton(null);
		};
	}, [input, settings]);

	const current = STEPS[Math.min(step, STEPS.length - 1)];
	return (
		<div className="menu-setup" role="status" ref={root}>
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
