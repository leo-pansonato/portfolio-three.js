import { ReactNode } from "react";

import { VehicleAssistsConfig } from "../../data/vehicles/types";
import { arcPath, polarPoint } from "../gauge";
import { LampStates, Light } from "../telltales";

/** Raio do arco das luzes e largura da faixa atrás delas (unidades do mostrador) */
const RADIUS = 45;
const BAND = 21;
/** Ângulo de cada luz: estabilidade, tração, ABS e freio de mão (graus a partir das 12 h) */
const ANGLES = [-57, -19, 19, 57] as const;
/** Quanto cada símbolo acompanha a inclinação do arco (0 = em pé, 1 = tangente) */
const TILT = 0.45;

interface TelltaleArcProps {
	lamps: LampStates;
	/** Nomes que o carro real usa */
	assists: Readonly<VehicleAssistsConfig>;
}

/** Símbolos centrados na origem, com cerca de 20 unidades, no traçado da ISO 2575 */
const CAR = (
	<g fill="none" stroke="currentColor" strokeLinejoin="round" strokeLinecap="round">
		<path
			strokeWidth="1.5"
			d="M-8 .4v-3.800l1.2-.9 1.9-4.300c.4-.9 1-1.3 1.9-1.300h6c.9 0 1.5.4 1.9 1.300l1.9 4.3 1.2.9V.4H5.600v-1.200h-11.200V.4z"
		/>
		<path strokeWidth="1.2" d="M-5 -4.900H5" />
		<path strokeWidth="1.9" d="M-3.6 2.800c-4 2.2 4 4.1 0 7M3.6 2.800c-4 2.2 4 4.1 0 7" />
	</g>
);

const BRAKE_RING = (
	<g fill="none" stroke="currentColor" strokeLinecap="round">
		<circle r="7.2" strokeWidth="1.5" />
		<path strokeWidth="1.6" d="M-8.8 -6.400a11.5 11.5 0 0 0 0 12.800M8.8 -6.400a11.5 11.5 0 0 1 0 12.8" />
	</g>
);

function label(text: string, y: number, size: number): ReactNode {
	return (
		<text y={y} fontSize={size}>
			{text}
		</text>
	);
}

/** Símbolo reduzido com o texto do modo embaixo (OFF, MDM, SPORT) */
function captioned(symbol: ReactNode, caption: string): ReactNode {
	return (
		<>
			<g transform="translate(0 -3.2) scale(0.74)">{symbol}</g>
			{label(caption, 10, caption.length > 3 ? 6.8 : 8)}
		</>
	);
}

/** Luzes do painel em arco acima da marcha: em espera ficam só esboçadas */
export default function TelltaleArc({ lamps, assists }: TelltaleArcProps) {
	const { stabilityName } = assists;
	const sport = assists.stability.sport.label;
	const abs = (
		<>
			{BRAKE_RING}
			{label("ABS", 2.4, 7)}
		</>
	);
	const slots: { key: string; light: Light; name: string; symbol: ReactNode }[] = [
		{
			key: "stability",
			light: lamps.stability,
			name:
				lamps.stabilityMode === "off"
					? `${stabilityName} desligado`
					: lamps.stabilityMode === "sport"
						? `${stabilityName} em modo ${sport}`
						: `${stabilityName} agindo`,
			symbol:
				lamps.stabilityMode === "normal" ? CAR : captioned(CAR, lamps.stabilityMode === "off" ? "OFF" : sport),
		},
		{
			key: "traction",
			light: lamps.traction,
			name: `Controle de tração ${lamps.tractionOff ? "desligado" : "agindo"}`,
			symbol: lamps.tractionOff ? (
				<>
					{label("TC", 0, 10)}
					{label("OFF", 9, 8)}
				</>
			) : (
				label("TC", 4.5, 13)
			),
		},
		{
			key: "abs",
			light: lamps.abs,
			name: `ABS ${lamps.absOff ? "desligado" : "agindo"}`,
			symbol: lamps.absOff ? captioned(abs, "OFF") : abs,
		},
		{
			key: "parking",
			light: lamps.parking,
			name: "Freio de mão puxado",
			symbol: (
				<>
					{BRAKE_RING}
					{label("P", 3.9, 11)}
				</>
			),
		},
	];
	return (
		<g className="hud-lamps">
			<path className="hud-lamps__band" d={arcPath(RADIUS, ANGLES[0] - 3, ANGLES[3] + 3)} strokeWidth={BAND} />
			{slots.map(({ key, light, name, symbol }, i) => {
				const { x, y } = polarPoint(RADIUS, ANGLES[i]);
				return (
					<g
						key={key}
						className="hud-lamp"
						data-lamp={key}
						data-light={light}
						role="img"
						aria-label={name}
						aria-hidden={light === "idle"}
						transform={`translate(${x} ${y}) rotate(${ANGLES[i] * TILT})`}
					>
						{symbol}
					</g>
				);
			})}
		</g>
	);
}
