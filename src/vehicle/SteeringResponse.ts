import { PacejkaCurve, VehicleDefinition } from "../data/vehicles/types";
import { aerodynamicDownforce } from "./aerodynamics";
import { magicFormula, peakSlip } from "./Tire";
import { STANDARD_GRAVITY } from "./VehicleTelemetry";

/**
 * Velocidades entre as quais o comando passa de direto a suavizado (m/s): manobrando, só a rapidez do volante limita
 */
const SMOOTHING_SPEED = [6, 28] as const;
/** Tempo do centro ao fim do curso em velocidade (s): segurando uma tecla; e com o analógico ou voltando ao centro */
const PRESS_TIME = 0.5;
const MOVE_TIME = 0.2;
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
	 * Avança a suavização. A tecla é tudo ou nada: em velocidade o comando enche aos poucos, e um toque vira um desvio
	 * pequeno. Contraesterçar não espera.
	 * @param input comando do motorista (−1 a 1; positivo vira à esquerda)
	 * @param digital ele veio de uma tecla
	 * @param forwardSpeed velocidade para a frente (m/s)
	 * @param travel direção em que o eixo dianteiro anda (rad; positiva à esquerda)
	 * @returns o comando suavizado
	 */
	filter(input: number, digital: boolean, forwardSpeed: number, travel: number, dt: number): number {
		const [slow, fast] = SMOOTHING_SPEED;
		const smoothing = Math.min(1, Math.max(0, (forwardSpeed - slow) / (fast - slow)));
		const centering = this.command * (input - this.command) < 0;
		const pressing = digital && !centering ? 1 - this.recovery(Math.sign(input) * travel) : 0;
		const time = smoothing * (MOVE_TIME + (PRESS_TIME - MOVE_TIME) * pressing);
		const step = time > 0 ? (dt * this.speed) / time : Infinity;
		this.command += Math.min(step, Math.max(-step, input - this.command));
		return this.command;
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
		const rear = lookup(this.rearSlip, share) * (1 - this.recovery(sliding));
		let angle = turning + lookup(this.frontSlip, share) - rear + share * sliding;
		if (toLock) angle += share * share * share * Math.max(0, maxSteerVal - angle);
		return side * Math.min(share * maxSteerVal, angle);
	}

	/** Quanto (0–1) o carro escorrega para o lado do comando: 1 a partir da deriva do pico */
	private recovery(sliding: number): number {
		return Math.min(1, Math.max(0, sliding / this.frontSlip[TABLE_SIZE]));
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
