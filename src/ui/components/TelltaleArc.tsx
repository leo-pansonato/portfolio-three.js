import { ReactNode } from "react";

import { VehicleAssistsConfig } from "../../data/vehicles/types";
import { LampStates, Light } from "../telltales";

/** Raio do arco das luzes e do texto do modo, por fora delas (unidades do mostrador) */
const RADIUS = 43.5;
const CAPTION_RADIUS = 57.5;
/** Os símbolos são desenhados com 14 unidades de altura */
const SYMBOL_SCALE = 1.16;
/** Ângulo entre luzes vizinhas (graus); a do meio fica às 12 h e o eixo de cada uma passa pelo centro da marcha */
const SPACING = 30;

interface TelltaleArcProps {
	lamps: LampStates;
	/** Nomes que o carro real usa */
	assists: Readonly<VehicleAssistsConfig>;
}

/** Símbolos da ISO 2575 centrados na origem, com a mesma altura e o mesmo traço */
const STABILITY_SYMBOL = (
	<path d="M-7.2 0v-3l1.2-.9 1.5-3.1q.4-.8 1.3-.8h6.4q.9 0 1.3.8l1.5 3.1 1.2.9v3H5V-1H-5V0zM-5-4H5M-3 2.2c-3.2 1.7 3.2 3.3 0 5M3 2.200c-3.2 1.7 3.2 3.3 0 5" />
);

const ABS_SYMBOL = (
	<>
		<circle r="5.8" />
		<path d="M-7-5.400a9 9 0 0 0 0 10.800M7-5.400a9 9 0 0 1 0 10.8" />
		<text y="2.1" fontSize="6" fontWeight="700">
			ABS
		</text>
	</>
);

const TRACTION_SYMBOL = (
	<text y="3.5" fontSize="10">
		TC
	</text>
);

/** Luzes do painel em arco acima da marcha, tangentes a ele: em espera ficam só esboçadas */
export default function TelltaleArc({ lamps, assists }: TelltaleArcProps) {
	const { stabilityName } = assists;
	const sport = assists.stability.sport.label;
	const mode = lamps.stabilityMode;
	const slots: { key: string; light: Light; name: string; caption: string | null; symbol: ReactNode }[] = [
		{
			key: "stability",
			light: lamps.stability,
			name: stabilityName,
			caption: mode === "off" ? "OFF" : mode === "sport" ? sport : null,
			symbol: STABILITY_SYMBOL,
		},
		{
			key: "traction",
			light: lamps.traction,
			name: "Controle de tração",
			caption: lamps.tractionOff ? "OFF" : null,
			symbol: TRACTION_SYMBOL,
		},
		{
			key: "abs",
			light: lamps.abs,
			name: "ABS",
			caption: lamps.absOff ? "OFF" : null,
			symbol: ABS_SYMBOL,
		},
	];
	return (
		<g className="hud-lamps">
			{slots.map(({ key, light, name, caption, symbol }, i) => (
				<g
					key={key}
					className="hud-lamp"
					data-lamp={key}
					data-light={light}
					role="img"
					aria-label={caption ? `${name}: ${caption}` : `${name} agindo`}
					aria-hidden={light === "idle"}
					transform={`rotate(${(i - 1) * SPACING})`}
				>
					<g transform={`translate(0 ${-RADIUS}) scale(${SYMBOL_SCALE})`}>{symbol}</g>
					{caption && (
						<text className="hud-lamp__caption" y={-CAPTION_RADIUS} fontSize="6.6">
							{caption}
						</text>
					)}
				</g>
			))}
		</g>
	);
}
