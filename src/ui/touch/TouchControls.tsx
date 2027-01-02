import { CSSProperties, ReactNode, useEffect, useRef } from "react";

import "./touch.css";

import type { InputAction } from "../../input/InputBindings";
import type { TouchInput } from "../../input/InputManager";
import type { TouchTarget } from "../../input/TouchDriving";
import type HudStore from "../HudStore";
import { usePrompts } from "../prompts/Prompt";
import { connectTouch } from "./connectTouch";

/** Traço em 32 × 32 */
const ICONS = {
	throttle: "M11 27 14 5h8l2 22zM14.500 11h8M14 17h9M13.200 23h10",
	brake: "M6 9h20v11H6zM11 9v11M16 9v11M21 9v11M16 20v7",
	handbrake: "M16 7a9 9 0 1 0 0 18 9 9 0 0 0 0-18M5.500 8a14 14 0 0 0 0 16M26.500 8a14 14 0 0 1 0 16",
	boost: "M8 17l8-8 8 8M8 25l8-8 8 8",
	left: "M20 6 9 16l11 10",
	right: "M12 6l11 10-11 10",
	shiftUp: "M16 7v18M7 16h18",
	shiftDown: "M7 16h18",
	pause: "M12 8v16M20 8v16",
	camera: "M4 11h6l2-3h8l2 3h6v14H4zM16 13a5 5 0 1 0 0 10 5 5 0 0 0 0-10",
	reset: "M25 11A10.500 10.500 0 1 0 26.500 17M26 5v7h-7",
	page: "M6 25V7M6 25h20M10 20l5-6 4 3 6-8",
	center: "M16 5v22M5 16h6M21 16h6M8 13l-3 3 3 3M24 13l3 3-3 3",
} as const;

interface ButtonProps {
	icon: keyof typeof ICONS;
	label: string;
	children?: ReactNode;
}

/** Botão de segurar */
function Hold({ target, icon, label, children }: ButtonProps & { target: TouchTarget }) {
	return (
		<div className="touch-button" data-touch={target} data-slide role="button" aria-label={label}>
			<Icon name={icon}>{children}</Icon>
		</div>
	);
}

/** Botão de uma ação por toque */
function Tap({ action, icon, label, onRelease }: ButtonProps & { action: InputAction; onRelease?: boolean }) {
	return (
		<div className="touch-button" data-action={action} data-release={onRelease} role="button" aria-label={label}>
			<Icon name={icon} />
		</div>
	);
}

function Icon({ name, children }: { name: keyof typeof ICONS; children?: ReactNode }) {
	return (
		<svg viewBox="0 0 32 32" aria-hidden>
			<path d={ICONS[name]} />
			{children}
		</svg>
	);
}

/** Controles na tela: direção de um lado, pedais do outro, e a pista no meio move a câmera */
export default function TouchControls({ store, input }: { store: HudStore; input: TouchInput }) {
	const { settings } = usePrompts();
	const { touch, game, vehicles, telemetry } = settings;
	const { scheme } = touch;
	const manual = vehicles[game.vehicleId].transmission === "manual";
	const rootRef = useRef<HTMLDivElement>(null);
	const levelRef = useRef<HTMLElement>(null);

	useEffect(() => connectTouch(rootRef.current!, input), [input]);

	// a inclinação muda sem toque nenhum
	useEffect(() => {
		if (scheme !== "inclinar") return undefined;
		let shown = NaN;
		return store.onFrame(() => {
			const travel = Math.round(input.touch.travel * 100) / 100;
			if (travel === shown) return;
			shown = travel;
			levelRef.current!.style.transform = `translateX(${travel * 50}%)`;
		});
	}, [scheme, store, input]);

	const style = { "--touch-size": touch.size, "--touch-opacity": touch.opacity } as CSSProperties;
	return (
		<div
			className="touch"
			ref={rootRef}
			data-touch="look"
			data-mirrored={touch.mirrored || undefined}
			style={style}
		>
			{scheme === "arrastar" && (
				<div className="touch-steer touch-steer--drag" data-touch="steer">
					<i className="touch-stick" />
				</div>
			)}
			{scheme === "volante" && (
				<div className="touch-steer touch-steer--wheel" data-touch="steer">
					<svg viewBox="0 0 100 100" aria-hidden>
						<circle cx="50" cy="50" r="45" />
						<path d="M6 46c20-6 30-6 32 4s6 14 7 44M94 46c-20-6-30-6-32 4s-6 14-7 44M38 48q12-7 24 0" />
						<path className="touch-wheel__top" d="M45 5h10" />
					</svg>
				</div>
			)}
			{scheme === "setas" && (
				<div className="touch-arrows">
					<Hold target="left" icon="left" label="Esquerda" />
					<Hold target="right" icon="right" label="Direita" />
				</div>
			)}
			{scheme === "inclinar" && (
				<div className="touch-level" aria-hidden>
					<i ref={levelRef} />
				</div>
			)}
			<div className="touch-pedals">
				{manual && (
					<div className="touch-shift">
						<Tap action="shiftUp" icon="shiftUp" label="Subir marcha" />
						<Tap action="shiftDown" icon="shiftDown" label="Reduzir marcha" />
					</div>
				)}
				<div className="touch-pedal">
					<Hold target="handbrake" icon="handbrake" label="Freio de mão">
						<text x="16" y="20.500">
							P
						</text>
					</Hold>
					<Hold target="brake" icon="brake" label="Frear" />
				</div>
				<div className="touch-pedal touch-pedal--main">
					<Hold target="boost" icon="boost" label="Impulso" />
					<Hold target="throttle" icon="throttle" label="Acelerar" />
				</div>
			</div>
			<div className="touch-top">
				{telemetry.open && <Tap action="nextTelemetryPage" icon="page" label="Próxima página da telemetria" />}
				{scheme === "inclinar" && <Tap action="resetCamera" icon="center" label="Centralizar a inclinação" />}
				<Tap action="resetVehicle" icon="reset" label="Reposicionar o carro" />
				<Tap action="cycleCamera" icon="camera" label="Trocar câmera" />
				<Tap onRelease action="togglePause" icon="pause" label="Pausar" />
			</div>
		</div>
	);
}
