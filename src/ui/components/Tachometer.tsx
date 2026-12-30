import { ReactNode, useEffect, useId, useMemo, useRef } from "react";

import CriticalSpring from "../CriticalSpring";
import {
	arcPath,
	buildTicks,
	dialSegments,
	fractionToAngleDeg,
	HudVehicleSpec,
	polarPoint,
	rpmFraction,
	rpmToAngleDeg,
} from "../gauge";
import HudStore from "../HudStore";
import { HUD_ANIMATION } from "../tokens";

const R_TRACK = 92;
const R_LABEL = 78;
const NEEDLE_INNER = 53;
const NEEDLE_OUTER = 94;
/** Folga entre os segmentos do arco (graus) */
const SEGMENT_GAP = 3.4;

interface TachometerProps {
	store: HudStore;
	spec: HudVehicleSpec;
	reducedMotion: boolean;
	/** Luzes do painel, desenhadas dentro do mostrador (SVG) */
	telltales?: ReactNode;
	children?: ReactNode;
}

/** Conta-giros: arco em segmentos, faixa vermelha e ponteiro curto com mola crítica */
export default function Tachometer({ store, spec, reducedMotion, telltales, children }: TachometerProps) {
	const rootRef = useRef<HTMLDivElement>(null);
	const needleRef = useRef<SVGGElement>(null);
	const gradientId = useId();

	const geometry = useMemo(() => {
		const end = fractionToAngleDeg(1);
		const redline = rpmToAngleDeg(spec.redlineRpm, spec.dialMaxRpm);
		return {
			segments: dialSegments(spec, R_TRACK, SEGMENT_GAP),
			redline: arcPath(R_TRACK, redline, end),
			ticks: buildTicks(spec, 1000).map((tick) => ({
				...tick,
				outer: polarPoint(R_TRACK + 0.8, tick.angleDeg),
				inner: polarPoint(R_TRACK - 5.5, tick.angleDeg),
				labelAt: polarPoint(R_LABEL, tick.angleDeg),
			})),
		};
	}, [spec]);

	useEffect(() => {
		const root = rootRef.current;
		const needle = needleRef.current;
		if (!root || !needle) return undefined;

		const spring = new CriticalSpring(HUD_ANIMATION.needleOmega, spec.idleRpm);
		let lastAngle = Number.NaN;
		let shiftAlert = false;

		const write = (rpm: number) => {
			const fraction = rpmFraction(rpm, spec.dialMaxRpm);
			const angle = fractionToAngleDeg(fraction);
			if (Math.abs(angle - lastAngle) < HUD_ANIMATION.needleEpsilonDeg) return;
			lastAngle = angle;
			needle.setAttribute("transform", `rotate(${angle.toFixed(2)})`);
		};
		write(spring.value);

		const unsubscribe = store.onFrame((frame, dt) => {
			const target = Number.isFinite(frame.engineRpm) ? frame.engineRpm : spec.idleRpm;
			if (reducedMotion) spring.reset(target);
			else spring.step(target, dt);
			write(spring.value);

			const alert = frame.gear > 0 && spring.value >= spec.shiftAlertRpm;
			if (alert !== shiftAlert) {
				shiftAlert = alert;
				root.classList.toggle("is-shift", alert);
			}
		});
		return () => {
			unsubscribe();
			// o carro pode mudar com o aviso aceso, e o próximo começa apagado
			root.classList.remove("is-shift");
		};
	}, [store, spec, reducedMotion]);

	return (
		<div className="hud-tach" ref={rootRef}>
			<svg className="hud-tach__dial" viewBox="-100 -100 200 200">
				<linearGradient id={gradientId} x1="0" y1="1" x2="0" y2="0">
					<stop offset="0" stopColor="currentColor" stopOpacity="0" />
					<stop offset="0.55" stopColor="currentColor" />
				</linearGradient>
				<path className="hud-tach__track" d={geometry.segments} />
				<path className="hud-tach__redline" d={geometry.redline} />
				{geometry.ticks.map((tick) => (
					<line
						key={tick.rpm}
						className={`hud-tach__tick${tick.inRedline ? " is-red" : ""}`}
						x1={tick.inner.x}
						y1={tick.inner.y}
						x2={tick.outer.x}
						y2={tick.outer.y}
					/>
				))}
				{geometry.ticks
					.filter((tick) => tick.label !== null)
					.map((tick) => (
						<text
							key={`l${tick.rpm}`}
							className={`hud-tach__label${tick.inRedline ? " is-red" : ""}`}
							x={tick.labelAt.x}
							y={tick.labelAt.y}
						>
							{tick.label}
						</text>
					))}
				<g className="hud-tach__needle" ref={needleRef}>
					<polygon
						fill={`url(#${gradientId})`}
						points={`-0.5,${-NEEDLE_INNER} 0.5,${-NEEDLE_INNER} 1.6,${-NEEDLE_OUTER} -1.6,${-NEEDLE_OUTER}`}
					/>
				</g>
				{telltales}
			</svg>
			<div className="hud-tach__center">{children}</div>
		</div>
	);
}
