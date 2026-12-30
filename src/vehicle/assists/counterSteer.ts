/**
 * Contraesterço automático: na derrapagem o volante vai sozinho para onde o eixo dianteiro anda, como o de um carro
 * real solto (caster e torque autoalinhante levam a roda à deriva zero), e o motorista comanda a partir daí.
 */
export interface CounterSteerSettings {
	/** Quanto o volante acompanha a derrapagem (0–1; 1 = volante solto de um carro real) */
	strength: number;
	/** Fator sobre a velocidade com que ele gira sozinho */
	speed: number;
	/** Quanto virar para dentro da curva desvia as rodas desse ângulo, para manter o drift (picos de aderência) */
	authority: number;
}

export const DEFAULT_COUNTER_STEER: Readonly<CounterSteerSettings> = { strength: 1, speed: 1, authority: 1 };

/** Velocidade das rodas girando sozinhas (rad/s): ~1.700°/s no volante, o topo do que um motorista alcança */
export const SELF_STEER_SPEED = 2;

/** Deriva traseira em que começa e em que age por inteiro, em picos de aderência: dirigindo sem escorregar é zero */
const SLIDE_RANGE = [1, 1.5] as const;
/** Velocidades entre as quais entra em ação (m/s): devagar, a direção em que o eixo anda perde o sentido */
const SPEED_RANGE = [4, 8] as const;

/**
 * Peso do contraesterço (0–1), antes da intensidade escolhida
 * @param rearTravel direção em que o eixo traseiro anda em relação ao carro, que é a deriva dele (rad)
 * @param peakSlipAngle deriva do pico de aderência (rad)
 */
export function slideAmount(rearTravel: number, forwardSpeed: number, peakSlipAngle: number): number {
	return smoothstep(Math.abs(rearTravel) / peakSlipAngle, SLIDE_RANGE) * smoothstep(forwardSpeed, SPEED_RANGE);
}

function smoothstep(value: number, [from, to]: readonly [number, number]): number {
	const x = Math.min(1, Math.max(0, (value - from) / (to - from)));
	return x * x * (3 - 2 * x);
}
