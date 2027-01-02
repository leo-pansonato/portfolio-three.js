import { PacejkaCurve, VehicleDefinition } from "../data/vehicles/types";
import type { SteerSource } from "../input/InputFrame";
import { aerodynamicDownforce } from "./aerodynamics";
import { magicFormula, peakSlip } from "./Tire";
import { STANDARD_GRAVITY } from "./VehicleTelemetry";

/**
 * Velocidades entre as quais o comando passa de direto a suavizado (m/s): manobrando, só a rapidez do volante limita
 */
const SMOOTHING_SPEED = [6, 28] as const;
/**
 * Em velocidade, tempo do centro ao fim do curso (s) e parte do comando que vale na hora; em qualquer velocidade, fator
 * sobre a rapidez do volante do carro. A tecla não tem meio curso: ela já começa virando, e esperar o volante parece
 * atraso. O dedo é suave por si.
 */
const RESPONSE: Readonly<
	Record<SteerSource, { readonly time: number; readonly start: number; readonly wheel: number }>
> = {
	stick: { time: 0.14, start: 0, wheel: 1.5 },
	keys: { time: 0.15, start: 0.5, wheel: 2.5 },
	touch: { time: 0.05, start: 0, wheel: 2.5 },
};
/** Parte da aderência dianteira que o comando inteiro pede: no pico exato o pneu já só arrasta */
const FULL_SHARE = 0.98;
const TABLE_SIZE = 32;

/**
 * Do comando do motorista ao ângulo das rodas. O ganho de um carro cresce com o quadrado da velocidade: a 200 km/h,
 * meio grau nas rodas já pede metade da aderência. Então o comando não pede ângulo, e sim uma parte da aceleração
 * lateral que os pneus dão naquela velocidade, e o ângulo sai do equilíbrio do modelo de bicicleta em curva constante:
 * δ = L·a/v² + αf(a) − αr(a), com as derivas lidas das curvas dos pneus. Sem THREE nem DOM.
 */
export default class SteeringResponse {
	/** Fator do jogador sobre a rapidez com que o comando chega às rodas em velocidade */
	speed = 1;

	/** Comando já suavizado (−1 a 1; positivo vira à esquerda) */
	private command = 0;
	private readonly wheelbase: number;
	/** Aceleração lateral que o eixo dianteiro sustenta, por aceleração contra o chão (adimensional) */
	private readonly friction: number;
	/** Derivas dos eixos (rad) com o comando de 0 a 1, em passos iguais */
	private readonly frontSlip: Float64Array;
	private readonly rearSlip: Float64Array;

	constructor(private readonly definition: Readonly<VehicleDefinition>) {
		const { wheels, tire } = definition;
		this.wheelbase = wheels.adjustments[0].position.x - wheels.adjustments[2].position.x;
		this.friction = FULL_SHARE * tire.lateral.peakFriction * tire.axleGrip.front;
		this.frontSlip = slipTable(tire.lateral, FULL_SHARE);
		this.rearSlip = slipTable(tire.lateral, FULL_SHARE * Math.min(1, tire.axleGrip.front / tire.axleGrip.rear));
	}

	/**
	 * Avança a suavização
	 * @param input comando do motorista (−1 a 1; positivo vira à esquerda)
	 * @param source por onde ele veio
	 * @param forwardSpeed velocidade para a frente (m/s)
	 * @returns o comando suavizado
	 */
	filter(input: number, source: SteerSource, forwardSpeed: number, dt: number): number {
		const [slow, fast] = SMOOTHING_SPEED;
		const smoothing = Math.min(1, Math.max(0, (forwardSpeed - slow) / (fast - slow)));
		const { time, start } = RESPONSE[source];
		const step = smoothing > 0 ? (dt * this.speed) / (smoothing * time) : Infinity;
		if (start > 0 && Math.sign(input) * this.command < start * Math.abs(input)) this.command = start * input;
		this.command += Math.min(step, Math.max(-step, input - this.command));
		return this.command;
	}

	/** Fator sobre a rapidez com que o volante do carro gira */
	wheelRate(source: SteerSource): number {
		return RESPONSE[source].wheel;
	}

	/**
	 * Ângulo que as rodas procuram (rad; positivo à esquerda)
	 * @param command comando suavizado
	 * @param toLock sem a ajuda de direção: o fim do curso vai até o batente
	 */
	angle(command: number, forwardSpeed: number, travel: number, toLock: boolean): number {
		const { aerodynamics, configs, physics } = this.definition;
		const { maxSteerVal } = configs;
		if (forwardSpeed <= 0) return command * maxSteerVal;

		const share = Math.abs(command);
		const side = Math.sign(command);
		const pressing = STANDARD_GRAVITY + aerodynamicDownforce(aerodynamics, forwardSpeed) / physics.mass;
		const turning = (this.wheelbase * share * this.friction * pressing) / (forwardSpeed * forwardSpeed);
		// o que o eixo anda para esse lado além da própria curva: o carro está atravessado, e contraesterçar chega ao
		// pico de aderência a partir dali
		const sliding = Math.max(0, side * travel - turning);
		// 1 a partir da deriva do pico
		const recovery = Math.min(1, sliding / this.frontSlip[TABLE_SIZE]);
		const rear = lookup(this.rearSlip, share) * (1 - recovery);
		let angle = turning + lookup(this.frontSlip, share) - rear + share * sliding;
		if (toLock) angle += share * share * share * Math.max(0, maxSteerVal - angle);
		return side * Math.min(share * maxSteerVal, angle);
	}
}

/** Inverte a curva lateral do pneu: deriva para cada fração, de 0 a `full`, da força máxima */
function slipTable(lateral: Readonly<PacejkaCurve>, full: number): Float64Array {
	const peak = peakSlip(lateral);
	const table = new Float64Array(TABLE_SIZE + 1);
	for (let i = 1; i <= TABLE_SIZE; i++) {
		let low = 0;
		let high = peak;
		for (let k = 0; k < 50; k++) {
			const middle = (low + high) / 2;
			if (magicFormula(lateral, middle) < (full * i) / TABLE_SIZE) low = middle;
			else high = middle;
		}
		table[i] = high;
	}
	return table;
}

function lookup(table: Float64Array, share: number): number {
	const position = Math.min(1, share) * TABLE_SIZE;
	const index = Math.min(TABLE_SIZE - 1, Math.floor(position));
	return table[index] + (table[index + 1] - table[index]) * (position - index);
}
