import type { VehicleDefinition } from "../../../data/vehicles/types";
import { formatQuantity, UnitSettings } from "../../../settings/units";

const WIDTH = 480;
const HEIGHT = 120;

/** Giro do motor pela velocidade, uma reta por marcha: mostra até onde cada uma vai */
export default function GearChart({ car, units }: { car: VehicleDefinition; units: UnitSettings }) {
	const { powertrain, physics } = car;
	const tops = powertrain.gearRatios.map(
		(ratio) => (powertrain.revLimitRpm * Math.PI * physics.wheelRadius) / (30 * ratio * powertrain.finalDriveRatio),
	);
	const fastest = Math.max(...tops);
	return (
		<svg
			className="tuning-gears"
			viewBox={`0 0 ${WIDTH} ${HEIGHT + 22}`}
			role="img"
			aria-label="Velocidade de cada marcha"
		>
			<path className="tuning-gears__axis" d={`M0 ${HEIGHT}H${WIDTH}M0 0H${WIDTH}`} />
			{tops.map((top, i) => {
				const x = (WIDTH * top) / fastest;
				// cada marcha começa no giro em que a anterior termina
				const from = i === 0 ? 0 : (WIDTH * tops[i - 1]) / fastest;
				return (
					<g key={i}>
						<path d={`M${from} ${HEIGHT * (1 - from / x)}L${x} 0`} />
						<text x={x - 4} y={HEIGHT + 17} textAnchor="end">
							{formatQuantity("speed", top, units).split("\u00a0")[0]}
						</text>
					</g>
				);
			})}
		</svg>
	);
}
