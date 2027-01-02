import { useState } from "react";
import type { TouchScheme } from "../../../input/TouchDriving";
import { GameSettings, TOUCH_RANGES } from "../../../settings/settings";
import { Action, Range, SkewButton, Toggle } from "../controls";
import type { MenuActions } from "../mountMenu";
import { TabProps } from "./TabProps";

const SCHEMES: readonly { value: TouchScheme; label: string; hint: string }[] = [
	{ value: "setas", label: "Setas", hint: "Um botão para cada lado" },
	{ value: "arrastar", label: "Deslizar", hint: "Encoste o polegar e leve-o para os lados" },
	{ value: "volante", label: "Volante", hint: "Gire o volante na tela" },
	{ value: "inclinar", label: "Inclinar", hint: "Vire o aparelho como um volante" },
];

const percent = (value: number) => `${Math.round(value * 100)}%`;

/** Controles na tela do celular e o que o aparelho oferece */
export default function TouchPanel({ settings, state, actions }: TabProps & { actions: MenuActions }) {
	const { touch } = state;
	const set = (change: Partial<GameSettings["touch"]>) => settings.set("touch", change);
	const [installation, setInstallation] = useState(actions.installation);
	const install = () => {
		actions.install();
		setInstallation(actions.installation());
	};
	return (
		<>
			<h2>Direção</h2>
			<div className="menu-presets menu-presets--grid" role="group" aria-label="Direção">
				{SCHEMES.map(({ value, label, hint }) => (
					<SkewButton
						key={value}
						className="menu-preset"
						pressed={touch.scheme === value}
						onClick={() => set({ scheme: value })}
					>
						{label}
						<small>{hint}</small>
					</SkewButton>
				))}
			</div>
			<div className="menu-rows">
				<Toggle
					label="Acelerar sozinho"
					hint="Você cuida da direção e do freio"
					value={touch.autoThrottle}
					onChange={(autoThrottle) => set({ autoThrottle })}
				/>
				<Toggle
					label="Inverter os lados"
					hint="Pedais à esquerda e direção à direita"
					value={touch.mirrored}
					onChange={(mirrored) => set({ mirrored })}
				/>
				<Range
					label="Sensibilidade da direção"
					min={TOUCH_RANGES.sensitivity[0]}
					max={TOUCH_RANGES.sensitivity[1]}
					step={0.1}
					value={touch.sensitivity}
					format={percent}
					onChange={(sensitivity) => set({ sensitivity })}
				/>
				<Range
					label="Tamanho dos botões"
					min={TOUCH_RANGES.size[0]}
					max={TOUCH_RANGES.size[1]}
					step={0.1}
					value={touch.size}
					format={percent}
					onChange={(size) => set({ size })}
				/>
				<Range
					label="Opacidade dos botões"
					min={TOUCH_RANGES.opacity[0]}
					max={TOUCH_RANGES.opacity[1]}
					step={0.05}
					value={touch.opacity}
					format={percent}
					onChange={(opacity) => set({ opacity })}
				/>
			</div>
			<h2>Aparelho</h2>
			<div className="menu-rows">
				{"vibrate" in navigator && (
					<Toggle
						label="Vibrar nas batidas"
						value={touch.vibration}
						onChange={(vibration) => set({ vibration })}
					/>
				)}
				{document.fullscreenEnabled && (
					<Toggle
						label="Tela cheia ao dirigir"
						value={touch.fullscreen}
						onChange={(fullscreen) => set({ fullscreen })}
					/>
				)}
				{installation === "pronta" && (
					<Action
						label="Jogar pela tela inicial"
						hint="Abre em tela cheia, como um aplicativo"
						button="Instalar"
						onClick={install}
					/>
				)}
				{installation === "compartilhar" && (
					<p className="menu-lead">
						Para jogar em tela cheia, toque em Compartilhar e em Adicionar à Tela de Início.
					</p>
				)}
			</div>
			<div className="menu-actions">
				<SkewButton onClick={() => settings.restore("touch")}>Restaurar padrão</SkewButton>
			</div>
		</>
	);
}
