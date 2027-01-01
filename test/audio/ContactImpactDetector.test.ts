import { describe, expect, it, vi } from "vitest";
import ContactImpactDetector, {
	ContactEventSource,
	impactIntensityFromImpulse,
} from "../../src/audio/ContactImpactDetector";
import { ContactForceEvent, createContactForceEvent, PhysicsBody, Vec3Like } from "../../src/physics/PhysicsWorld";
import { createRapierSim } from "../support/rapierSim";

vi.mock("../../src/loaders/ModelLoader", () => ({
	default: class {
		async loadModel(): Promise<null> {
			return null;
		}
		clearCache(): void {}
	},
}));

const FRAME = 1 / 60;
/** Corpo com velocidade constante no eixo X (m/s) */
function movingBody(speed = 0): PhysicsBody {
	return {
		getLinearVelocity: (out: Vec3Like) => Object.assign(out, { x: speed, y: 0, z: 0 }),
		getVelocityAtPoint: (_point: Vec3Like, out: Vec3Like) => Object.assign(out, { x: speed, y: 0, z: 0 }),
	} as unknown as PhysicsBody;
}
const chassis = movingBody(20);
const box = movingBody(5);
const wall = movingBody();

/** Eventos do quadro: [outro corpo, impulso (N·s)] */
function frameEvents(...pairs: Array<[PhysicsBody | null, number, PhysicsBody?]>): ContactEventSource {
	const events: ContactForceEvent[] = pairs.map(([other, impulse, self]) => ({
		...createContactForceEvent(),
		bodyA: other,
		bodyB: self ?? chassis,
		impulse,
	}));
	return { contactEventCount: () => events.length, getContactEvent: (i) => events[i] };
}

const none = frameEvents();

describe("impactos por eventos de contato", () => {
	it("intensidade: zero abaixo do mínimo, cresce em escala log e satura", () => {
		expect(impactIntensityFromImpulse(10)).toBe(0);
		const box72 = impactIntensityFromImpulse(118);
		const box144 = impactIntensityFromImpulse(218);
		const heavy = impactIntensityFromImpulse(10000);
		expect(box72).toBeGreaterThan(0.4);
		expect(box144).toBeGreaterThan(box72);
		expect(heavy).toBeGreaterThan(0.9);
		expect(impactIntensityFromImpulse(50000)).toBe(1);
	});

	it("soa no início do contato e não repete enquanto o contato continua", () => {
		const detector = new ContactImpactDetector();
		expect(detector.update(frameEvents([box, 118]), chassis, FRAME)).toBeCloseTo(
			impactIntensityFromImpulse(118),
			12,
		);
		for (let i = 0; i < 30; i++) expect(detector.update(frameEvents([box, 5000]), chassis, FRAME)).toBe(0);
	});

	it("diz onde o carro bateu e onde raspa, pelo contato mais forte", () => {
		const detector = new ContactImpactDetector();
		const events = frameEvents([box, 500], [wall, 5000]);
		Object.assign(events.getContactEvent(0).point, { x: 1, y: 0, z: -0.9 });
		Object.assign(events.getContactEvent(1).point, { x: 2, y: 0, z: 0.9 });
		detector.update(events, chassis, FRAME);
		expect(detector.impactPoint).toEqual({ x: 2, y: 0, z: 0.9 });
		for (let i = 0; i < 5; i++) detector.update(events, chassis, FRAME);
		expect(detector.scrape.impulse).toBe(5000);
		expect(detector.scrapePoint).toEqual({ x: 2, y: 0, z: 0.9 });
	});

	it("contato que começa fraco soa uma vez quando o impulso fica audível", () => {
		const detector = new ContactImpactDetector();
		expect(detector.update(frameEvents([box, 18]), chassis, FRAME)).toBe(0);
		expect(detector.update(frameEvents([box, 135]), chassis, FRAME)).toBeCloseTo(
			impactIntensityFromImpulse(135),
			12,
		);
		expect(detector.update(frameEvents([box, 900]), chassis, FRAME)).toBe(0);
	});

	it("quadros sem passo de física (alta taxa de quadros) não quebram o contato", () => {
		const detector = new ContactImpactDetector();
		const fast = 1 / 240;
		expect(detector.update(frameEvents([box, 200]), chassis, fast)).toBeGreaterThan(0);
		for (let i = 0; i < 20; i++) {
			const events = i % 4 === 3 ? frameEvents([box, 200]) : none;
			expect(detector.update(events, chassis, fast)).toBe(0);
		}
	});

	it("contato novo depois de uma pausa soa de novo, respeitando o intervalo mínimo por par", () => {
		const detector = new ContactImpactDetector();
		expect(detector.update(frameEvents([box, 200]), chassis, FRAME)).toBeGreaterThan(0);
		for (let i = 0; i < 7; i++) detector.update(none, chassis, FRAME);
		expect(detector.update(frameEvents([box, 200]), chassis, FRAME)).toBe(0);
		for (let i = 0; i < 12; i++) detector.update(none, chassis, FRAME);
		expect(detector.update(frameEvents([box, 200]), chassis, FRAME)).toBeGreaterThan(0);
	});

	it("pares independentes; soma os eventos do par no quadro; ignora contatos de outros corpos", () => {
		const detector = new ContactImpactDetector();
		expect(detector.update(frameEvents([box, 200]), chassis, FRAME)).toBeGreaterThan(0);
		expect(detector.update(frameEvents([box, 200], [wall, 6000], [wall, 6000]), chassis, FRAME)).toBeCloseTo(
			impactIntensityFromImpulse(12000),
			12,
		);
		const other = new ContactImpactDetector();
		expect(other.update(frameEvents([box, 9000, wall]), chassis, FRAME)).toBe(0);
	});

	it("até 1 km/h não soa, nem quando o carro encostado sai deslizando", () => {
		const detector = new ContactImpactDetector();
		const slow = movingBody(1 / 3.6);
		const touch = (body: PhysicsBody) => detector.update(frameEvents([wall, 5000, body]), body, FRAME);
		for (let i = 0; i < 10; i++) expect(touch(slow)).toBe(0);
		for (let i = 0; i < 10; i++) expect(touch(chassis)).toBe(0);
	});

	it("vale a velocidade de antes da batida: o muro para o carro no mesmo quadro", () => {
		const detector = new ContactImpactDetector();
		detector.update(none, movingBody(1.1 / 3.6), FRAME);
		const stopped = movingBody();
		expect(detector.update(frameEvents([wall, 400, stopped]), stopped, FRAME)).toBeGreaterThan(0);
	});

	it.each([
		["bmw_f82", 0.8, 0],
		["bmw_f82", 2, 1],
		["mercedes_g63", 0.8, 0],
		["mercedes_g63", 2, 1],
	])("%s encostando de frente num muro a %s km/h: %d batida", async (id, kmh, expected) => {
		const sim = await createRapierSim(id);
		const world = sim.physicsWorld;
		const body = sim.player.physics.chassisBody;
		for (let i = 0; i < 60; i++) sim.frame(FRAME);
		const position = body.getPosition({ x: 0, y: 0, z: 0 });
		const gap = 0.02;
		const nose = Math.max(...sim.player.getDefinition().physics.hulls[0].filter((_, i) => i % 3 === 0));
		const front = position.x + nose + gap;
		const barrier = world.createRigidBody({ type: "static", position: { x: front + 0.5, y: 1, z: position.z } });
		world.createCollider({ shape: "cuboid", halfExtents: { x: 0.5, y: 1, z: 5 } }, barrier);
		body.setLinearVelocity({ x: kmh / 3.6, y: 0, z: 0 });

		const detector = new ContactImpactDetector();
		let impacts = 0;
		let touched = false;
		for (let i = 0; i < 40; i++) {
			sim.frame(FRAME);
			touched ||= world.contactEventCount() > 0;
			if (detector.update(world, body, FRAME) > 0) impacts++;
		}
		// sem contato, o silêncio não provaria nada
		expect(touched).toBe(true);
		expect(impacts).toBe(expected);
	});

	it("raspagem: começa depois da batida, usa a velocidade relativa do contato mais forte e acaba com ele", () => {
		const detector = new ContactImpactDetector();
		detector.update(frameEvents([wall, 900]), chassis, FRAME);
		expect(detector.scrape).toEqual({ impulse: 0, slide: 0 });
		for (let i = 0; i < 3; i++) detector.update(frameEvents([wall, 80], [box, 30]), chassis, FRAME);
		expect(detector.scrape).toEqual({ impulse: 80, slide: 20 });
		// sem passo da física neste quadro, o contato continua valendo
		detector.update(none, chassis, FRAME);
		expect(detector.scrape).toEqual({ impulse: 80, slide: 20 });
		for (let i = 0; i < 7; i++) detector.update(none, chassis, FRAME);
		expect(detector.scrape).toEqual({ impulse: 0, slide: 0 });
	});

	it("raspagem contra outro corpo conta o deslize entre os dois", () => {
		const detector = new ContactImpactDetector();
		for (let i = 0; i < 5; i++) detector.update(frameEvents([box, 60]), chassis, FRAME);
		expect(detector.scrape).toEqual({ impulse: 60, slide: 15 });
	});

	it.each(["bmw_f82", "mercedes_g63"])("%s raspando num muro a 72 km/h: uma batida e o arranhado", async (id) => {
		const sim = await createRapierSim(id);
		const world = sim.physicsWorld;
		const body = sim.player.physics.chassisBody;
		for (let i = 0; i < 60; i++) sim.frame(FRAME);
		const position = body.getPosition({ x: 0, y: 0, z: 0 });
		const barrier = world.createRigidBody({
			type: "static",
			position: { x: position.x + 60, y: 0.5, z: position.z + 3 },
		});
		world.createCollider({ shape: "cuboid", halfExtents: { x: 60, y: 0.5, z: 0.3 } }, barrier);
		const angle = 0.09;
		body.setRotation({ x: 0, y: -Math.sin(angle / 2), z: 0, w: Math.cos(angle / 2) });
		body.setLinearVelocity({ x: 20 * Math.cos(angle), y: 0, z: 20 * Math.sin(angle) });

		const detector = new ContactImpactDetector();
		let impacts = 0;
		let scraping = 0;
		for (let i = 0; i < 100; i++) {
			sim.frame(FRAME);
			if (detector.update(world, body, FRAME) > 0) impacts++;
			if (detector.scrape.impulse > 0) {
				scraping++;
				expect(detector.scrape.slide).toBeGreaterThan(13);
				expect(detector.scrape.slide).toBeLessThan(21);
			}
		}
		expect(impacts).toBeGreaterThanOrEqual(1);
		expect(impacts).toBeLessThanOrEqual(2);
		expect(scraping).toBeGreaterThan(15);
	});

	it.each(["bmw_f82", "mercedes_g63"])(
		"%s batendo a 72 km/h numa caixa do cenário (5 kg): um impacto audível",
		async (id) => {
			const sim = await createRapierSim(id);
			const world = sim.physicsWorld;
			for (let i = 0; i < 60; i++) sim.frame(FRAME);
			sim.input.throttle = true;
			while (sim.player.getTelemetry().forwardSpeed < 20) sim.frame(FRAME);
			sim.input.throttle = false;
			const position = sim.player.physics.chassisBody.getPosition({ x: 0, y: 0, z: 0 });
			const crate = world.createRigidBody({
				type: "dynamic",
				position: { x: position.x + 10, y: 1.5, z: position.z },
			});
			world.createCollider({ shape: "cuboid", halfExtents: { x: 1.5, y: 1.5, z: 1.5 }, density: 5 / 27 }, crate);

			const detector = new ContactImpactDetector();
			const impacts: number[] = [];
			for (let i = 0; i < 90; i++) {
				sim.frame(FRAME);
				const intensity = detector.update(world, sim.player.physics.chassisBody, FRAME);
				if (intensity > 0) impacts.push(intensity);
			}
			expect(impacts).toHaveLength(1);
			expect(impacts[0]).toBeGreaterThan(0.4);
		},
	);
});
