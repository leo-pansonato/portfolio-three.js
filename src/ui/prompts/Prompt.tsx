import { createContext, ReactNode, useContext, useSyncExternalStore } from "react";

import "./prompts.css";

import type DeviceStore from "../../input/DeviceStore";
import type { InputDevice } from "../../input/DeviceStore";
import type { PadControl } from "../../input/InputBindings";
import { PAD, PadFamily } from "../../input/padLayout";
import { keyLabel, resolveKeys } from "../../settings/keys";
import { resolveButtons } from "../../settings/padButtons";
import type { GameSettings } from "../../settings/settings";
import type SettingsStore from "../../settings/SettingsStore";
import PadGlyph, { DpadGlyph, padButtonName } from "./PadGlyph";

/** De onde as dicas tiram o dispositivo em uso e os comandos trocados pelo jogador */
export interface PromptSource {
	readonly device: DeviceStore;
	readonly settings: SettingsStore;
}

export const PromptContext = createContext<PromptSource | null>(null);

interface InputPrompts {
	readonly device: InputDevice;
	readonly family: PadFamily;
	readonly settings: GameSettings;
}

/** Dispositivo em uso, símbolos do controle e comandos em vigor */
export function usePrompts(): InputPrompts {
	const { device, settings } = useContext(PromptContext)!;
	const { device: current, padFamily } = useSyncExternalStore(device.subscribe, device.getState);
	const state = useSyncExternalStore(settings.subscribe, settings.getState);
	const { symbols } = state.pad;
	return { device: current, family: symbols === "auto" ? padFamily : symbols, settings: state };
}

/** Comandos de navegação: as teclas e os botões são fixos em todas as telas */
const MENU_PROMPTS = {
	confirm: { keys: ["Enter"], pad: [PAD.south] },
	back: { keys: ["Esc"], pad: [PAD.east] },
	action: { keys: ["T"], pad: [PAD.west] },
	extra: { keys: ["Z"], pad: [PAD.north] },
	tabs: { keys: ["Q", "E"], pad: [PAD.l1, PAD.r1] },
	menu: { keys: ["Esc"], pad: [PAD.start] },
	horizontal: { keys: ["←", "→"], pad: [PAD.left, PAD.right] },
	vertical: { keys: ["↑", "↓"], pad: [PAD.up, PAD.down] },
} as const;
export type MenuPrompt = keyof typeof MENU_PROMPTS;

/** Símbolo do comando no dispositivo em uso; no toque não há o que mostrar */
export function Prompt({ of }: { of: MenuPrompt }) {
	const { device, family } = usePrompts();
	if (device === "touch") return null;
	const { keys, pad } = MENU_PROMPTS[of];
	if (device === "keys") return keys.map((key) => <kbd key={key}>{key}</kbd>);
	if (of === "horizontal" || of === "vertical") return <DpadGlyph buttons={pad} />;
	return pad.map((button) => <PadGlyph key={button} button={button} family={family} />);
}

/** Símbolo de um comando de dirigir, com a tecla ou o botão que o jogador escolheu */
export function ControlPrompt({ control }: { control: PadControl }) {
	const { device, family, settings } = usePrompts();
	if (device === "touch") return null;
	if (device === "pad") {
		const button = resolveButtons(settings.pad.buttons)[control];
		return button === undefined ? (
			<span className="prompt-cap">—</span>
		) : (
			<PadGlyph button={button} family={family} />
		);
	}
	return <kbd>{keyLabel(resolveKeys(settings.keys)[control][0] ?? "—")}</kbd>;
}

/** O mesmo, para o meio de uma frase; null no toque */
export function useControlName(): (control: PadControl) => string | null {
	const { device, family, settings } = usePrompts();
	return (control) => {
		if (device === "touch") return null;
		if (device === "keys") return keyLabel(resolveKeys(settings.keys)[control][0] ?? "—");
		const button = resolveButtons(settings.pad.buttons)[control];
		return button === undefined ? "—" : padButtonName(button, family);
	};
}

/** Uma dica da legenda: o símbolo e o que ele faz */
export function Hint({ of, children }: { of: MenuPrompt; children: ReactNode }) {
	return (
		<span className="prompt">
			<Prompt of={of} /> {children}
		</span>
	);
}

/** Legenda de uma tela, sempre no mesmo canto e na mesma ordem; some no toque */
export function Legend({ children }: { children: ReactNode }) {
	return usePrompts().device === "touch" ? null : <p className="prompt-legend">{children}</p>;
}
