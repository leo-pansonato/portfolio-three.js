import { useEffect, useState, useSyncExternalStore } from "react";

import type { InputDevice } from "../../../input/DeviceStore";
import type { PadControl } from "../../../input/InputBindings";
import type { PadInput } from "../../../input/InputManager";
import { PAD_FAMILIES, PadFamily, padName } from "../../../input/padLayout";
import { assignKey, isAssignable, keyLabel, resolveKeys } from "../../../settings/keys";
import { assignButton, findScheme, PAD_SCHEMES, resolveButtons } from "../../../settings/padButtons";
import type { BoundControl } from "../../../settings/settings";
import PadGlyph, { StickGlyph } from "../../prompts/PadGlyph";
import { usePrompts } from "../../prompts/Prompt";
import { Action, Choice, Range, SkewButton } from "../controls";
import { focusNext } from "../focusNavigation";
import type MenuStore from "../MenuStore";
import type { MenuActions } from "../mountMenu";
import PadSetup from "./PadSetup";
import TouchPanel from "./TouchPanel";
import { TabProps } from "./TabProps";

/** Comandos na ordem em que se aprende a usá-los */
const CONTROLS: readonly { control: BoundControl; label: string }[] = [
	{ control: "throttle", label: "Acelerar" },
	{ control: "brake", label: "Frear e ré" },
	{ control: "left", label: "Esquerda" },
	{ control: "right", label: "Direita" },
	{ control: "shiftUp", label: "Subir marcha" },
	{ control: "shiftDown", label: "Reduzir marcha" },
	{ control: "handbrake", label: "Freio de mão" },
	{ control: "boost", label: "Impulso" },
	{ control: "cycleCamera", label: "Trocar câmera" },
	{ control: "resetCamera", label: "Centralizar a câmera" },
	{ control: "resetVehicle", label: "Reposicionar o carro" },
	{ control: "toggleTransmission", label: "Câmbio automático ou manual" },
	{ control: "cycleStability", label: "Controle de estabilidade" },
	{ control: "toggleTraction", label: "Controle de tração" },
	{ control: "toggleAbs", label: "Freios ABS" },
	{ control: "selectVehicle1", label: "BMW M4" },
	{ control: "selectVehicle2", label: "Mercedes G63" },
	{ control: "toggleTelemetry", label: "Abrir a telemetria" },
	{ control: "nextTelemetryPage", label: "Próxima página da telemetria" },
	{ control: "cycleHud", label: "Painel automático, completo ou oculto" },
	{ control: "toggleAudio", label: "Ligar ou desligar o som" },
];

const SYMBOL_NAMES: Readonly<Record<PadFamily | "auto", string>> = {
	auto: "Automático",
	playstation: "PlayStation",
	xbox: "Xbox",
	nintendo: "Nintendo",
	generic: "Por posição",
};

interface ControlsTabProps extends TabProps {
	store: MenuStore;
	input: PadInput;
	actions: MenuActions;
}

/** Comandos do teclado, do controle ou da tela; abre no que o jogador está usando */
export default function ControlsTab(props: ControlsTabProps) {
	const { device } = usePrompts();
	const [shown, setShown] = useState<InputDevice>(device);
	return (
		<>
			<div className="menu-presets menu-presets--slim" role="group" aria-label="Dispositivo">
				<SkewButton className="menu-preset" pressed={shown === "keys"} onClick={() => setShown("keys")}>
					Teclado e mouse
				</SkewButton>
				<SkewButton className="menu-preset" pressed={shown === "pad"} onClick={() => setShown("pad")}>
					Controle
				</SkewButton>
				{/* num computador sem tela de toque, a aba só confundiria */}
				{navigator.maxTouchPoints > 0 && (
					<SkewButton className="menu-preset" pressed={shown === "touch"} onClick={() => setShown("touch")}>
						Toque
					</SkewButton>
				)}
			</div>
			{shown === "keys" && <Keyboard {...props} />}
			{shown === "pad" && <Pad {...props} />}
			{shown === "touch" && <TouchPanel {...props} />}
		</>
	);
}

function Keyboard({ settings, state, store }: ControlsTabProps) {
	const [waiting, setWaiting] = useState<BoundControl | null>(null);
	const keys = resolveKeys(state.keys);

	useEffect(() => {
		if (!waiting) return undefined;
		// antes de todos: a tecla escolhida não pode navegar no menu nem fechá-lo
		const capture = (event: KeyboardEvent) => {
			event.preventDefault();
			event.stopImmediatePropagation();
			const key = event.key.toLowerCase();
			if (key !== "escape") {
				if (!isAssignable(key)) return;
				settings.set("keys", assignKey(settings.getState().keys, waiting, key));
			}
			setWaiting(null);
		};
		const cancel = () => setWaiting(null);
		// no controle, qualquer botão desiste
		store.intercept = cancel;
		window.addEventListener("keydown", capture, true);
		window.addEventListener("pointerdown", cancel);
		return () => {
			store.intercept = null;
			window.removeEventListener("keydown", capture, true);
			window.removeEventListener("pointerdown", cancel);
		};
	}, [waiting, settings, store]);

	return (
		<>
			<p className="menu-lead">
				Selecione um comando para trocar a tecla. Com o mouse, clique na pista para olhar em volta e use a roda
				para aproximar.
			</p>
			<div className="menu-keys">
				{CONTROLS.map(({ control, label }) => (
					<button
						key={control}
						type="button"
						className="menu-key"
						data-nav
						data-waiting={control === waiting || undefined}
						onClick={() => setWaiting(control)}
					>
						<span>{label}</span>
						{control === waiting ? (
							<em>Pressione uma tecla</em>
						) : (
							<span className="menu-key__caps">
								{keys[control].length === 0 && "—"}
								{keys[control].map((key) => (
									<kbd key={key}>{keyLabel(key)}</kbd>
								))}
							</span>
						)}
					</button>
				))}
			</div>
			<div className="menu-actions">
				<SkewButton onClick={() => settings.restore("keys")}>Restaurar padrão</SkewButton>
			</div>
		</>
	);
}

function Pad({ settings, state, input, actions }: ControlsTabProps) {
	const [waiting, setWaiting] = useState<PadControl | null>(null);
	const [setup, setSetup] = useState(false);
	const { padId, padMapped } = useSyncExternalStore(input.device.subscribe, input.device.getState);
	const { family } = usePrompts();
	const { pad } = state;
	const buttons = resolveButtons(pad.buttons);
	const scheme = findScheme(pad.buttons);

	useEffect(() => {
		if (!waiting) return undefined;
		const stop = () => setWaiting(null);
		const cancel = (event: KeyboardEvent) => {
			event.preventDefault();
			event.stopImmediatePropagation();
			stop();
		};
		input.capturePadButton((button) => {
			const chosen = settings.getState().pad.buttons;
			settings.set("pad", { buttons: assignButton(chosen, waiting, button) });
			stop();
		});
		window.addEventListener("keydown", cancel, true);
		window.addEventListener("pointerdown", stop);
		return () => {
			input.capturePadButton(null);
			window.removeEventListener("keydown", cancel, true);
			window.removeEventListener("pointerdown", stop);
		};
	}, [waiting, settings, input]);

	const closeSetup = () => {
		setSetup(false);
		focusNext();
	};
	const forget = (id: string) => {
		const { [id]: _taught, ...layouts } = pad.layouts;
		settings.set("pad", { layouts });
		focusNext();
	};
	if (setup) return <PadSetup settings={settings} input={input} onClose={closeSetup} />;
	return (
		<>
			<p className="menu-lead" role="status">
				{padId === null
					? "Nenhum controle em uso. Ligue um e aperte qualquer botão dele."
					: padMapped
						? `${padName(padId)} em uso. Selecione um comando para trocar o botão.`
						: "Não conhecemos este controle. Use “Configurar botões” para ensinar onde fica cada um."}
			</p>
			<div className="menu-columns">
				<div className="menu-keys menu-keys--single">
					<div className="menu-key">
						<span>Dirigir</span>
						<span className="menu-key__caps">
							<StickGlyph side="L" />
						</span>
					</div>
					<div className="menu-key">
						<span>Olhar em volta</span>
						<span className="menu-key__caps">
							<StickGlyph side="R" />
						</span>
					</div>
					{CONTROLS.map(({ control, label }) => {
						if (control === "left" || control === "right") return null;
						const button = buttons[control];
						return (
							<button
								key={control}
								type="button"
								className="menu-key"
								data-nav
								data-waiting={control === waiting || undefined}
								disabled={padId === null}
								onClick={() => setWaiting(control)}
							>
								<span>{label}</span>
								{control === waiting ? (
									<em>Aperte um botão</em>
								) : (
									<span className="menu-key__caps">
										{button === undefined ? "—" : <PadGlyph button={button} family={family} />}
									</span>
								)}
							</button>
						);
					})}
				</div>
				<aside className="menu-aside">
					<h3>Ajustes do controle</h3>
					<Choice
						label="Esquema"
						value={String(scheme)}
						options={[
							...PAD_SCHEMES.map(({ name }, i) => ({ value: String(i), label: name })),
							...(scheme < 0 ? [{ value: "-1", label: "Personalizado" }] : []),
						]}
						onChange={(index) =>
							Number(index) >= 0 && settings.set("pad", { buttons: PAD_SCHEMES[Number(index)].buttons })
						}
					/>
					<Choice
						label="Símbolos"
						value={pad.symbols}
						options={(["auto", ...PAD_FAMILIES] as const).map((value) => ({
							value,
							label: SYMBOL_NAMES[value],
						}))}
						onChange={(symbols) => settings.set("pad", { symbols })}
					/>
					<Range
						label="Vibração"
						hint="Alguns navegadores e controles não vibram"
						min={0}
						max={1}
						step={0.1}
						value={pad.rumble}
						format={(value) => (value === 0 ? "Não" : `${Math.round(value * 100)}%`)}
						onChange={(rumble) => {
							settings.set("pad", { rumble });
							actions.testRumble();
						}}
					/>
					{padId !== null && (
						<Action
							next
							label="Botões trocados?"
							button="Configurar botões"
							onClick={() => setSetup(true)}
						/>
					)}
					{padId !== null && padId in pad.layouts && (
						<Action label="Configuração sua" button="Voltar à original" onClick={() => forget(padId)} />
					)}
				</aside>
			</div>
		</>
	);
}
