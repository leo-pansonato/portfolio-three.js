import type { CSSProperties, ReactNode } from "react";

import type { VehicleFigures } from "../../../game/garage/figures";
import { rate, Rating } from "../../../game/garage/ratings";
import { decimal, UnitSettings } from "../../../settings/units";
import { ClassSummary, Figures } from "../../menu/garage/Figures";

const RATINGS: readonly (readonly [Rating, string])[] = [
	["speed", "Velocidade"],
	["handling", "Curvas"],
	["acceleration", "Aceleração"],
	["launch", "Arrancada"],
	["braking", "Frenagem"],
	["offroad", "Fora do asfalto"],
];

const SHOWN: readonly (keyof VehicleFigures)[] = [
	"power",
	"torque",
	"mass",
	"frontWeight",
	"topSpeed",
	"launch",
	"braking",
	"lap",
];

interface StatsPanelProps {
	now: VehicleFigures | null;
	/** Carro com a mudança; ausente quando não há uma */
	next?: VehicleFigures | null;
	units: UnitSettings;
	children?: ReactNode;
}

/** Classe, notas e números do carro, antes e depois da mudança */
export default function StatsPanel({ now, next, units, children }: StatsPanelProps) {
	const before = now && rate(now);
	const after = next ? rate(next) : before;
	return (
		<aside className="tuning-stats" aria-label="Desempenho do carro">
			<ClassSummary now={now} next={next} />
			<dl className="tuning-ratings">
				{RATINGS.map(([name, label]) => {
					const from = before?.[name] ?? 0;
					const to = after?.[name] ?? 0;
					const style = {
						"--from": Math.min(from, to) / 10,
						"--to": Math.max(from, to) / 10,
					} as CSSProperties;
					const trend = Math.abs(to - from) < 0.05 ? undefined : to > from ? "better" : "worse";
					return (
						<div key={name} style={style} data-trend={trend}>
							<dt>{label}</dt>
							<dd>{after ? decimal(to, 1) : "…"}</dd>
							<i aria-hidden />
						</div>
					);
				})}
			</dl>
			<Figures now={now} next={next} units={units} only={SHOWN} />
			{children}
		</aside>
	);
}
