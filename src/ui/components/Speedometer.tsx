import { useEffect, useRef } from "react";

import { formatSpeed, leadingZeros, stableInteger } from "../format";
import HudStore from "../HudStore";
import { UNITS, UnitSettings } from "../../settings/units";
import { damp } from "../smoothing";
import { HUD_ANIMATION } from "../tokens";

const DIGITS = 3;

/** Velocidade: suavizada, com histerese e algarismos tabulares; escrita direto no DOM */
export default function Speedometer({ store, unit }: { store: HudStore; unit: UnitSettings["speed"] }) {
	const leadRef = useRef<HTMLSpanElement>(null);
	const valueRef = useRef<HTMLSpanElement>(null);

	useEffect(() => {
		const lead = leadRef.current;
		const value = valueRef.current;
		if (!lead || !value) return undefined;

		const perKmh = UNITS.speed[unit].scale / 3.6;
		let smoothed = store.frame.speedKmh * perKmh;
		let shown = -1;
		return store.onFrame((frame, dt) => {
			smoothed = damp(smoothed, frame.speedKmh * perKmh, HUD_ANIMATION.speedLambda, dt);
			const next = stableInteger(smoothed, shown, HUD_ANIMATION.speedHysteresisKmh);
			if (next === shown) return;
			shown = next;
			const text = formatSpeed(next);
			value.textContent = text;
			lead.textContent = leadingZeros(text, DIGITS);
		});
	}, [store, unit]);

	return (
		<div className="hud-speed">
			<span className="hud-speed__unit">{UNITS.speed[unit].label}</span>
			<span className="hud-speed__number">
				<span className="hud-speed__lead" ref={leadRef}>
					00
				</span>
				<span className="hud-speed__value" ref={valueRef}>
					0
				</span>
			</span>
		</div>
	);
}
