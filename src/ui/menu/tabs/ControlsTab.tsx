import { useEffect, useState } from "react";

import { assignKey, isAssignable, keyLabel, resolveKeys } from "../../../settings/keys";
import type { BoundControl } from "../../../settings/settings";
import { SkewButton } from "../controls";
import { TabProps } from "./TabProps";

/** Comandos na ordem em que se aprende a usá-los, com o botão correspondente no controle */
const CONTROLS: readonly { control: BoundControl; label: string; pad?: string }[] = [
	{ control: "throttle", label: "Acelerar", pad: "RT" },
	{ control: "brake", label: "Frear e ré", pad: "LT" },
	{ control: "left", label: "Esquerda", pad: "Analógico" },
	{ control: "right", label: "Direita", pad: "Analógico" },
	{ control: "shiftUp", label: "Subir marcha", pad: "B" },
	{ control: "shiftDown", label: "Reduzir marcha", pad: "X" },
	{ control: "handbrake", label: "Freio de mão", pad: "A" },
	{ control: "boost", label: "Impulso", pad: "RB" },
	{ control: "cycleCamera", label: "Trocar câmera", pad: "Y" },
	{ control: "resetVehicle", label: "Reposicionar o carro", pad: "Back" },
	{ control: "toggleTransmission", label: "Câmbio automático ou manual" },
	{ control: "cycleStability", label: "Controle de estabilidade" },
	{ control: "toggleTraction", label: "Controle de tração" },
	{ control: "toggleAbs", label: "Freios ABS" },
	{ control: "selectVehicle1", label: "BMW M4", pad: "Direcional ←" },
	{ control: "selectVehicle2", label: "Mercedes G63", pad: "Direcional →" },
	{ control: "cycleHud", label: "Painel automático, completo ou oculto" },
	{ control: "toggleAudio", label: "Ligar ou desligar o som" },
];

export default function ControlsTab({ settings, state }: TabProps) {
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
		window.addEventListener("keydown", capture, true);
		window.addEventListener("pointerdown", cancel);
		return () => {
			window.removeEventListener("keydown", capture, true);
			window.removeEventListener("pointerdown", cancel);
		};
	}, [waiting, settings]);

	return (
		<>
			<h2>Controles</h2>
			<p className="menu-lead">
				Selecione um comando para trocar a tecla. Com o mouse, clique na pista para olhar em volta e use a roda
				para aproximar.
			</p>
			<div className="menu-keys">
				{CONTROLS.map(({ control, label, pad }) => (
					<button
						key={control}
						type="button"
						className="menu-key"
						data-nav
						data-waiting={control === waiting || undefined}
						onClick={() => setWaiting(control)}
					>
						<span>{label}</span>
						{pad && <small>{pad}</small>}
						{control === waiting ? (
							<em>Pressione uma tecla</em>
						) : (
							<span className="menu-key__caps">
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
