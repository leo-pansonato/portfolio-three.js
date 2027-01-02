/** Jeitos de virar o volante no celular */
export const TOUCH_SCHEMES = ["arrastar", "volante", "setas", "inclinar"] as const;
export type TouchScheme = (typeof TOUCH_SCHEMES)[number];

/** Onde o dedo encostou: um botão de dirigir, a área do volante ou a pista */
export const TOUCH_TARGETS = ["throttle", "brake", "handbrake", "boost", "left", "right", "steer", "look"] as const;
export type TouchTarget = (typeof TOUCH_TARGETS)[number];

/** Botões entre os quais o dedo desliza sem levantar */
const ARROWS: readonly TouchTarget[] = ["left", "right"];
const PEDALS: readonly TouchTarget[] = ["throttle", "brake", "handbrake", "boost"];

/** Caminho do dedo até o fim do volante, ao arrastar (px, no tamanho normal) */
export const DRAG_TRAVEL = 80;
/** Giro do volante na tela até o fim (rad) */
export const WHEEL_TRAVEL = 1.9;
/** Folga no centro e expoente da curva: o começo do movimento é fino */
const DEADZONE = 0.04;
const CURVE = 1.35;

interface Finger {
	target: TouchTarget;
	x: number;
	y: number;
}

/**
 * Comandos do motorista a partir dos dedos na tela. Não conhece o DOM: quem desenha os controles diz em qual deles
 * cada dedo está.
 */
export default class TouchDriving {
	scheme: TouchScheme = "arrastar";
	/** O carro acelera sozinho; frear continua com o jogador */
	autoThrottle = false;
	/** Multiplica o volante (1 = normal) */
	sensitivity = 1;
	/** Tamanho dos controles: o caminho do dedo acompanha */
	size = 1;
	/** Centro do volante na tela (px) */
	wheelX = 0;
	wheelY = 0;

	/** Volante antes da curva de resposta (−1 a 1); é o que a tela mostra */
	travel = 0;
	/** Movimento de câmera desde a última leitura (px) */
	lookX = 0;
	lookY = 0;

	/** De onde o dedo partiu, ao arrastar (px) */
	origin = 0;

	private readonly fingers = new Map<number, Finger>();
	/** Dedos em cada lugar */
	private readonly held = Object.fromEntries(TOUCH_TARGETS.map((target) => [target, 0])) as Record<
		TouchTarget,
		number
	>;
	private steering: number | null = null;
	/** O jogador já encostou num controle: antes disso o carro não sai sozinho */
	private engaged = false;

	down(id: number, target: TouchTarget, x: number, y: number): void {
		this.up(id);
		this.fingers.set(id, { target, x, y });
		this.held[target]++;
		if (target !== "look") this.engaged = true;
		if (target !== "steer" || this.steering !== null) return;
		this.steering = id;
		this.origin = x;
		this.travel = 0;
	}

	/** @param over botão embaixo do dedo agora; quem já estava num do mesmo grupo passa para ele sem levantar o dedo */
	move(id: number, x: number, y: number, over: TouchTarget | null = null): void {
		const finger = this.fingers.get(id);
		if (!finger) return;
		if (finger.target === "look") {
			this.lookX += x - finger.x;
			this.lookY += y - finger.y;
		} else if (id === this.steering) this.turn(finger, x, y);
		else if (over && over !== finger.target && canSlide(finger.target, over)) {
			this.held[finger.target]--;
			this.held[over]++;
			finger.target = over;
		}
		finger.x = x;
		finger.y = y;
	}

	up(id: number): void {
		const finger = this.fingers.get(id);
		if (!finger) return;
		this.fingers.delete(id);
		this.held[finger.target]--;
		if (id !== this.steering) return;
		this.steering = null;
		this.travel = 0;
	}

	/** Solta tudo: a tela mudou ou o navegador tomou os dedos */
	reset(): void {
		this.fingers.clear();
		for (const target of TOUCH_TARGETS) this.held[target] = 0;
		this.steering = null;
		this.travel = 0;
		this.lookX = this.lookY = 0;
		this.engaged = false;
	}

	isHeld(target: TouchTarget): boolean {
		return this.held[target] > 0;
	}

	/** O impulso já acelera: o polegar não alcança os dois */
	get throttle(): number {
		const alone = this.autoThrottle && this.engaged && !this.isHeld("brake");
		return this.isHeld("throttle") || this.isHeld("boost") || alone ? 1 : 0;
	}

	get brake(): number {
		return this.isHeld("brake") ? 1 : 0;
	}

	/** Setas são tudo ou nada, como as teclas */
	get steerDigital(): boolean {
		return this.scheme === "setas";
	}

	/** Volante (−1 esquerda, +1 direita) */
	get steer(): number {
		if (this.steerDigital) return Number(this.isHeld("right")) - Number(this.isHeld("left"));
		return shapeTravel(this.travel);
	}

	private turn(finger: Finger, x: number, y: number): void {
		if (this.scheme === "volante") {
			const before = Math.atan2(finger.y - this.wheelY, finger.x - this.wheelX);
			let turned = Math.atan2(y - this.wheelY, x - this.wheelX) - before;
			if (turned > Math.PI) turned -= 2 * Math.PI;
			else if (turned < -Math.PI) turned += 2 * Math.PI;
			this.travel = clampUnit(this.travel + (turned * this.sensitivity) / WHEEL_TRAVEL);
			return;
		}
		const reach = (DRAG_TRAVEL * this.size) / this.sensitivity;
		// passado o fim do curso, o centro acompanha o dedo: a volta responde na hora
		this.origin = Math.min(Math.max(this.origin, x - reach), x + reach);
		this.travel = (x - this.origin) / reach;
	}
}

/** Curva do volante para o toque e a inclinação */
export function shapeTravel(travel: number): number {
	const size = (Math.abs(travel) - DEADZONE) / (1 - DEADZONE);
	return size > 0 ? Math.sign(travel) * Math.min(1, size) ** CURVE : 0;
}

function canSlide(from: TouchTarget, to: TouchTarget): boolean {
	return [ARROWS, PEDALS].some((group) => group.includes(from) && group.includes(to));
}

function clampUnit(value: number): number {
	return Math.min(1, Math.max(-1, value));
}
