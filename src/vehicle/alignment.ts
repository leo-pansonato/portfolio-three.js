import type { WheelAlignment } from "../data/vehicles/types";

/** Aderência que a roda perde por se inclinar sobre o piso (1/rad²): cerca de 0,5% a 1° e 4,5% a 3° */
const LEAN_LOSS = 16.4;
/** Parte da inclinação da carroceria que chega à roda; o resto a geometria da suspensão corrige (estimativa) */
const BODY_LEAN_SHARE = 0.6;
/** Inclinação a que a deformação do pneu equivale quando ele faz de força lateral o que tem de carga (rad; estimativa) */
const CARCASS_LEAN = 0.05;
/** Inclinação além da qual a perda não cresce (rad) */
const MAX_LEAN = 0.15;

/**
 * Aderência de uma roda em relação à que ela teria com a geometria de fábrica, na mesma situação. Reta, a roda em pé
 * segura mais; em curva, a cambagem negativa compensa a carroceria, que joga a roda de fora para fora.
 * @param side 1 na direita, −1 na esquerda
 * @param bodyLean inclinação da carroceria para a direita em relação ao piso (rad)
 * @param sideForce força lateral do pneu ÷ carga, no último passo (positiva para a direita)
 * @param steer esterço da roda (rad; positivo para a esquerda); 0 nas traseiras
 */
export function alignmentGrip(
	{ factory, current }: { factory: WheelAlignment; current: WheelAlignment },
	front: boolean,
	side: number,
	bodyLean: number,
	sideForce: number,
	steer: number,
): number {
	if (current === factory) return 1;
	const roll = BODY_LEAN_SHARE * bodyLean - CARCASS_LEAN * sideForce;
	return contact(lean(current, front, side, roll, steer)) / contact(lean(factory, front, side, roll, steer));
}

/** Inclinação da roda em relação ao piso (rad; positiva com o topo para fora) */
function lean({ camber, caster }: WheelAlignment, front: boolean, side: number, roll: number, steer: number): number {
	return (front ? camber.front : camber.rear) + side * (roll - caster * steer);
}

function contact(lean: number): number {
	const limited = Math.min(MAX_LEAN, Math.max(-MAX_LEAN, lean));
	return 1 - LEAN_LOSS * limited * limited;
}
