import { formatGear } from "../format";

/**
 * Correção horizontal de cada algarismo (em): a fonte itálica deixa folgas desiguais nos lados, e o número sairia do
 * centro do círculo. Medida pelo desenho de cada um; a vertical é igual para todos e está no CSS.
 */
const OPTICAL_SHIFT: Readonly<Record<string, number>> = {
	"1": -0.018,
	"2": 0.01,
	"4": 0.015,
	"6": 0.008,
	"7": -0.022,
	"9": 0.007,
	R: 0.011,
	N: 0.007,
};

interface GearIndicatorProps {
	gear: number;
	previousGear: number;
	refusedShifts: number;
}

/** Marcha num círculo; cada troca remonta o valor e dispara a animação de entrada (CSS), e cada recusa acende o aro */
export default function GearIndicator({ gear, previousGear, refusedShifts }: GearIndicatorProps) {
	const direction = gear > previousGear ? "up" : gear < previousGear ? "down" : "none";
	const text = formatGear(gear);
	return (
		<div className="hud-gear" data-direction={direction} data-gear={text}>
			<span key={`p${gear}`} className="hud-gear__pulse" />
			{refusedShifts > 0 && <span key={`r${refusedShifts}`} className="hud-gear__refusal" />}
			<span key={gear} className="hud-gear__value" style={{ left: `${OPTICAL_SHIFT[text] ?? 0}em` }}>
				{text}
			</span>
		</div>
	);
}
