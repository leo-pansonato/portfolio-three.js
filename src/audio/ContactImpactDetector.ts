import { PhysicsBody, PhysicsWorld, Vec3Like } from "../physics/PhysicsWorld";
import { ScrapeContact } from "./bodyContact";

/** O que o detector lê do mundo físico */
export type ContactEventSource = Pick<PhysicsWorld, "contactEventCount" | "getContactEvent">;

/** Impulso de contato mínimo que soa (N·s) e o de impacto pleno (N·s); entre eles, escala logarítmica */
const MIN_IMPULSE = 20;
const FULL_IMPULSE = 20000;
/** Só há batida se o carro vinha, ou desliza sobre o outro corpo, mais rápido que isto (m/s): 1 km/h */
const MIN_SPEED = 1 / 3.6;
/** Nível do impacto mais fraco que soa (0–1) */
const MIN_INTENSITY = 0.25;
/** Sem eventos do par por mais que isto (s), o contato terminou e o próximo é um impacto novo */
const CONTACT_GAP = 0.1;
/** Intervalo mínimo entre impactos do mesmo par (s) */
const MIN_INTERVAL = 0.15;
/** O contato raspa depois deste tempo (s): antes, é a própria batida */
const SCRAPE_DELAY = 0.04;
const MAX_PAIRS = 8;

interface PairSlot {
	used: boolean;
	other: PhysicsBody | null;
	/** Início do contato em curso (s) */
	since: number;
	/** Último instante com evento do par (s) */
	lastSeen: number;
	lastTrigger: number;
	/** Impulso somado do par no quadro (N·s) */
	impulse: number;
	/** Deslize entre os dois corpos no ponto de contato (m/s) */
	slide: number;
	/** Último ponto de contato no mundo (m) */
	readonly point: Vec3Like;
	/** Quadro em que o par teve evento */
	frame: number;
	/** O contato em curso já soou (ou foi descartado pela velocidade ou pelo intervalo mínimo) */
	triggered: boolean;
}

function copyPoint(from: Readonly<Vec3Like>, to: Vec3Like): void {
	to.x = from.x;
	to.y = from.y;
	to.z = from.z;
}

/** Intensidade (0–1) de um impulso de contato (N·s); 0 abaixo do mínimo */
export function impactIntensityFromImpulse(impulse: number): number {
	if (impulse < MIN_IMPULSE) return 0;
	const t = Math.log(impulse / MIN_IMPULSE) / Math.log(FULL_IMPULSE / MIN_IMPULSE);
	return Math.min(1, MIN_INTENSITY + (1 - MIN_INTENSITY) * t);
}

/**
 * Impactos e raspagens de um corpo pelos eventos de força de contato do PhysicsWorld: cada contato soa uma vez, no primeiro
 * quadro com impulso audível (contato contínuo, como empurrar uma caixa, não repete), acima de 1 km/h e com intervalo mínimo
 * por par; enquanto continua, `scrape` diz com que força e velocidade ele desliza.
 * Estado fixo por par, sem alocação por quadro.
 */
export default class ContactImpactDetector {
	/** Contato deslizando com mais força neste quadro; zerado se não há */
	readonly scrape: ScrapeContact = { impulse: 0, slide: 0 };
	/** Onde o último impacto soou e onde o carro raspa, no mundo (m) */
	readonly impactPoint = { x: 0, y: 0, z: 0 };
	readonly scrapePoint = { x: 0, y: 0, z: 0 };
	private readonly slots: PairSlot[] = [];
	private readonly velocity = { x: 0, y: 0, z: 0 };
	private readonly otherVelocity = { x: 0, y: 0, z: 0 };
	/** Velocidade do corpo no quadro anterior (m/s): no quadro do contato, a batida já o freou */
	private lastSpeed = 0;
	private time = 0;
	private frame = 0;

	constructor() {
		for (let i = 0; i < MAX_PAIRS; i++) {
			this.slots.push({
				used: false,
				other: null,
				since: -Infinity,
				lastSeen: -Infinity,
				lastTrigger: -Infinity,
				impulse: 0,
				slide: 0,
				point: { x: 0, y: 0, z: 0 },
				frame: -1,
				triggered: false,
			});
		}
	}

	/**
	 * Lê os eventos do último update da física
	 * @param deltaTime tempo do quadro (s)
	 * @returns intensidade (0–1) do impacto novo mais forte do quadro; 0 se não houve
	 */
	update(events: ContactEventSource, body: PhysicsBody, deltaTime: number): number {
		this.time += deltaTime;
		this.frame++;
		const count = events.contactEventCount();
		for (let i = 0; i < count; i++) {
			const event = events.getContactEvent(i);
			let other: PhysicsBody | null;
			if (event.bodyA === body) other = event.bodyB;
			else if (event.bodyB === body) other = event.bodyA;
			else continue;
			const slot = this.slotFor(other);
			if (slot.frame !== this.frame) {
				slot.frame = this.frame;
				if (this.time - slot.lastSeen > CONTACT_GAP) {
					slot.triggered = false;
					slot.since = this.time;
				}
				slot.lastSeen = this.time;
				slot.impulse = 0;
				slot.slide = 0;
			}
			copyPoint(event.point, slot.point);
			slot.impulse += event.impulse;
			slot.slide = Math.max(slot.slide, this.slideAt(event.point, body, other));
		}

		this.scrape.impulse = this.scrape.slide = 0;
		for (const slot of this.slots) {
			// entre dois passos da física o último contato continua valendo
			const touching = this.time - slot.lastSeen <= CONTACT_GAP && this.time - slot.since > SCRAPE_DELAY;
			if (!touching || slot.impulse <= this.scrape.impulse) continue;
			this.scrape.impulse = slot.impulse;
			this.scrape.slide = slot.slide;
			copyPoint(slot.point, this.scrapePoint);
		}

		let intensity = 0;
		for (const slot of this.slots) {
			if (slot.frame !== this.frame || slot.triggered) continue;
			const level = impactIntensityFromImpulse(slot.impulse);
			if (level === 0) continue;
			slot.triggered = true;
			if (Math.max(this.lastSpeed, slot.slide) <= MIN_SPEED) continue;
			if (this.time - slot.lastTrigger < MIN_INTERVAL) continue;
			slot.lastTrigger = this.time;
			if (level <= intensity) continue;
			intensity = level;
			copyPoint(slot.point, this.impactPoint);
		}
		const v = body.getLinearVelocity(this.velocity);
		this.lastSpeed = Math.hypot(v.x, v.y, v.z);
		return intensity;
	}

	/** Velocidade relativa no ponto (m/s): em contato, a parte que aproximaria os corpos é quase nula e resta o deslize */
	private slideAt(point: Readonly<Vec3Like>, body: PhysicsBody, other: PhysicsBody | null): number {
		const v = body.getVelocityAtPoint(point, this.velocity);
		if (!other) return Math.hypot(v.x, v.y, v.z);
		const o = other.getVelocityAtPoint(point, this.otherVelocity);
		return Math.hypot(v.x - o.x, v.y - o.y, v.z - o.z);
	}

	/** Par do corpo dado; sem par, reaproveita o visto há mais tempo */
	private slotFor(other: PhysicsBody | null): PairSlot {
		let oldest = this.slots[0];
		for (const slot of this.slots) {
			if (slot.used && slot.other === other) return slot;
			if (slot.lastSeen < oldest.lastSeen) oldest = slot;
		}
		oldest.used = true;
		oldest.other = other;
		oldest.since = -Infinity;
		oldest.lastSeen = -Infinity;
		oldest.lastTrigger = -Infinity;
		return oldest;
	}
}
