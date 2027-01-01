import { random } from "../../core/random";
import { TRAFFIC_COLORS, TRAFFIC_MODELS } from "../../data/traffic/trafficCars";
import { TRAFFIC_SYSTEM } from "../../world/randomSystems";
import type { RoadPlace } from "../../world/road/roadPlace";

/** Largura de uma faixa (m) */
export const LANE_WIDTH = 3.75;
/** Velocidade de cruzeiro na faixa da direita, quanto cada faixa à esquerda soma, e a variação entre carros (m/s) */
const SLOWEST_LANE = 85 / 3.6;
const LANE_GAIN = 9 / 3.6;
const CRUISE_SPREAD = 14 / 3.6;
/** Quanto um carro anda fora do meio da faixa (m): abre passagem para um terceiro entre alguns pares, e entre outros não */
const DRIFT = 0.5;

/** Seguir o da frente (Intelligent Driver Model): aceleração e freada confortáveis (m/s²), distância parado (m), tempo (s) */
const ACCELERATION = 1.6;
const BRAKING = 3;
const MIN_GAP = 4;
const HEADWAY = 1.1;
const HARDEST_BRAKING = 8;
/** 2·√(aceleração × freada) */
const BRAKING_SCALE = 2 * Math.sqrt(ACCELERATION * BRAKING);
/** Freada a partir da qual a luz acende (m/s²) */
const BRAKE_LIGHT = 0.8;

/** Trocar de faixa: quanto o da frente segura (m/s), espaço livre à frente e atrás (m), tempo até alcançar ou ser alcançado (s) */
const HELD_BACK = 2.5;
const LANE_FREE = { ahead: 22, behind: 14, time: 4 };
/** Velocidade de lado na troca (m/s) e espera entre duas (s) */
const LANE_CHANGE_SPEED = 1.1;
const LANE_CHANGE_WAIT = 8;

/** Onde os carros existem em relação ao jogador (m): somem atrás de `behind` e além de `ahead`, longe dos olhos */
const WINDOW = { behind: 170, ahead: 580 };
/** Trechos onde um carro entra, além de onde o desenho some (`TRAFFIC_FADE`): à frente de quem corre, atrás de quem anda mais devagar que o trânsito */
const ENTRY = { ahead: [525, 570], behind: [165, 140] } as const;
/** Espaço livre em volta de quem entra, e do jogador quando a pista é montada (m) */
const ENTRY_GAP = 26;
const START_CLEAR = { behind: 40, ahead: 110 };

export interface TrafficCar extends RoadPlace {
	/** Está na pista; fora dela espera uma vaga */
	active: boolean;
	/** Foi atingido: quem o move é a física, não o motorista */
	loose: boolean;
	/** Índice em `TRAFFIC_MODELS`, sempre o mesmo, e em `TRAFFIC_COLORS` */
	readonly model: number;
	color: number;
	/** Faixa, da esquerda (0) para a direita */
	lane: number;
	/** Distância do meio da faixa que este motorista prefere (m) */
	drift: number;
	/** Velocidade agora e a que ele quer (m/s) */
	speed: number;
	cruise: number;
	braking: boolean;
	/** Até poder trocar de faixa de novo (s) */
	wait: number;
}

/** O jogador, para o trânsito */
export interface TrafficDriver extends RoadPlace {
	/** Ao longo da via (m/s) */
	speed: number;
}

/**
 * Trânsito da rodovia em volta do jogador, em coordenadas da via: cada um segue o da frente, troca de faixa quando é
 * segurado e há espaço, e quem fica longe volta à pista adiante. Sorteio só pela semente e pela ordem de entrada.
 */
export default class TrafficFlow {
	readonly cars: readonly TrafficCar[];
	private entries = 0;
	private leaderSpeed = 0;

	constructor(
		count: number,
		private readonly lanes: number,
		private readonly seed: number,
	) {
		this.cars = Array.from({ length: count }, (_, i) => ({
			active: false,
			loose: false,
			model: i % TRAFFIC_MODELS.length,
			color: 0,
			lane: 0,
			drift: 0,
			along: 0,
			offset: 0,
			speed: 0,
			cruise: 0,
			braking: false,
			wait: 0,
		}));
	}

	/** Espalha os carros por toda a janela, longe de onde o jogador está */
	reset(driver: Readonly<TrafficDriver>): void {
		for (const car of this.cars) car.active = false;
		for (const car of this.cars) {
			for (let attempt = 0; attempt < 12 && !car.active; attempt++) {
				const span = WINDOW.ahead + ENTRY.behind[1];
				const ahead = this.draw(0) * span - ENTRY.behind[1];
				const clear = ahead < -START_CLEAR.behind || ahead > START_CLEAR.ahead;
				if (clear) this.enter(car, driver.along + ahead, driver);
				else this.entries++;
			}
		}
	}

	/** Tira do caminho quem está em cima de onde o jogador reaparece */
	clearAround(along: number): void {
		for (const car of this.cars) {
			const ahead = car.along - along;
			if (ahead > -START_CLEAR.behind && ahead < START_CLEAR.ahead) car.active = false;
		}
	}

	/** Avança um passo fixo (s) */
	step(dt: number, driver: Readonly<TrafficDriver>): void {
		for (const car of this.cars) {
			const ahead = car.along - driver.along;
			if (car.active && (ahead < -WINDOW.behind || ahead > WINDOW.ahead)) car.active = false;
			if (!car.active) this.tryEntry(car, driver);
			else if (!car.loose) this.drive(car, driver, dt);
		}
	}

	private drive(car: TrafficCar, driver: Readonly<TrafficDriver>, dt: number): void {
		const gap = this.gapAhead(car, car.offset, driver);
		const { leaderSpeed } = this;
		const wanted =
			MIN_GAP + Math.max(0, car.speed * HEADWAY + (car.speed * (car.speed - leaderSpeed)) / BRAKING_SCALE);
		const free = (car.speed / car.cruise) * (car.speed / car.cruise);
		const held = wanted / Math.max(gap, 0.5);
		const acceleration = Math.max(-HARDEST_BRAKING, ACCELERATION * (1 - free * free - held * held));
		car.speed = Math.max(0, car.speed + acceleration * dt);
		car.braking = acceleration < -BRAKE_LIGHT || car.speed < 0.5;
		car.along += car.speed * dt;

		car.wait -= dt;
		if (car.wait <= 0 && gap < 60 && leaderSpeed < car.cruise - HELD_BACK) this.changeLane(car, driver);
		const target = this.laneOffset(car.lane) + car.drift;
		const reach = Math.min(LANE_CHANGE_SPEED, 0.2 * car.speed) * dt;
		car.offset += Math.max(-reach, Math.min(reach, target - car.offset));
	}

	/** Passa para a faixa ao lado, de preferência a da esquerda, se couber */
	private changeLane(car: TrafficCar, driver: Readonly<TrafficDriver>): void {
		car.wait = 1;
		for (const lane of [car.lane - 1, car.lane + 1]) {
			if (lane < 0 || lane >= this.lanes || !this.isFree(car, lane, driver)) continue;
			car.lane = lane;
			car.wait = LANE_CHANGE_WAIT;
			return;
		}
	}

	private isFree(car: TrafficCar, lane: number, driver: Readonly<TrafficDriver>): boolean {
		const offset = this.laneOffset(lane);
		const blocks = (other: Readonly<TrafficDriver>) => {
			if (Math.abs(other.offset - offset) > 0.7 * LANE_WIDTH) return false;
			const ahead = other.along - car.along;
			const closing = ahead > 0 ? car.speed - other.speed : other.speed - car.speed;
			const room = (ahead > 0 ? LANE_FREE.ahead : LANE_FREE.behind) + LANE_FREE.time * Math.max(0, closing);
			return Math.abs(ahead) < room;
		};
		if (blocks(driver)) return false;
		// quem já está indo para essa faixa também a ocupa
		for (const other of this.cars)
			if (
				other !== car &&
				other.active &&
				(blocks(other) || (other.lane === lane && Math.abs(other.along - car.along) < LANE_FREE.ahead))
			)
				return false;
		return true;
	}

	/** Espaço até quem está à frente (m), que deixa a velocidade dele em `leaderSpeed`; sem ninguém, infinito */
	private gapAhead(car: TrafficCar, offset: number, driver: Readonly<TrafficDriver>): number {
		let nearest = Infinity;
		this.leaderSpeed = car.cruise;
		const consider = (other: Readonly<TrafficDriver>) => {
			const ahead = other.along - car.along;
			if (ahead <= 0 || ahead >= nearest || Math.abs(other.offset - offset) > 2) return;
			nearest = ahead;
			this.leaderSpeed = Math.max(0, other.speed);
		};
		consider(driver);
		for (const other of this.cars) if (other !== car && other.active) consider(other);
		// de centro a centro para para-choque a para-choque
		return nearest - 4.7;
	}

	private tryEntry(car: TrafficCar, driver: Readonly<TrafficDriver>): void {
		// quem corre mais que o trânsito encontra carros à frente; quem anda devagar é alcançado
		const [near, far] = driver.speed > SLOWEST_LANE || this.draw(1) < 0.3 ? ENTRY.ahead : ENTRY.behind;
		const distance = near + this.draw(0) * (far - near);
		this.enter(car, driver.along + (near === ENTRY.ahead[0] ? distance : -distance), driver);
	}

	/** Põe o carro na pista, numa faixa sorteada, se houver espaço */
	private enter(car: TrafficCar, along: number, driver: Readonly<TrafficDriver>): void {
		const lane = Math.floor(this.draw(2) * this.lanes);
		const offset = this.laneOffset(lane);
		const cruise = SLOWEST_LANE + LANE_GAIN * (this.lanes - 1 - lane) + CRUISE_SPREAD * (this.draw(3) - 0.5);
		const [color, drift] = [this.draw(4), this.draw(5)];
		this.entries++;
		if (along < 0) return;
		for (const other of this.cars)
			if (other.active && Math.abs(other.offset - offset) < 2.5 && Math.abs(other.along - along) < ENTRY_GAP)
				return;
		car.active = true;
		car.loose = false;
		car.color = Math.floor(color * TRAFFIC_COLORS.length);
		car.lane = lane;
		car.drift = DRIFT * (2 * drift - 1);
		car.along = along;
		car.offset = offset + car.drift;
		car.cruise = cruise;
		// se há fila à frente, já entra em velocidade de parar atrás dela
		const gap = this.gapAhead(car, car.offset, driver) - ENTRY_GAP / 2;
		car.speed = Math.min(cruise, this.leaderSpeed + Math.sqrt(2 * BRAKING * Math.max(0, gap)));
		car.braking = false;
		car.wait = LANE_CHANGE_WAIT * drift;
	}

	private laneOffset(lane: number): number {
		return (lane + 0.5 - this.lanes / 2) * LANE_WIDTH;
	}

	private draw(n: number): number {
		return random(this.seed, TRAFFIC_SYSTEM, this.entries, 0, n);
	}
}
