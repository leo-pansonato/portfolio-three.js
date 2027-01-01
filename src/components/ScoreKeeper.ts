import ScoreRun, { RunEnd, RunResult, ScoreDriver } from "../game/scoring/ScoreRun";
import CruisePay from "../game/economy/CruisePay";
import { BONUSES } from "../game/scoring/rules";
import { LANE_WIDTH } from "../game/traffic/TrafficFlow";
import type { PhysicsWorld } from "../physics/PhysicsWorld";
import { locateOnRoad, speedAlong } from "../world/road/roadPlace";
import type RoadWorld from "../world/RoadWorld";
import GameComponent from "./GameComponent";
import type Player from "./Player";
import type TrafficLayer from "./TrafficLayer";

/** Liga as regras da corrida de pontos e do passeio ao carro, à via e ao trânsito */
export default class ScoreKeeper extends GameComponent {
	readonly run = new ScoreRun();
	private readonly cruise = new CruisePay();
	/** Desligado, nada pontua; o passeio rende do mesmo jeito */
	enabled = true;
	/** O jogador dirige pela câmera de dentro */
	interior = false;
	onEnd: ((result: RunResult) => void) | null = null;
	onCruisePay: ((credits: number) => void) | null = null;
	private road: RoadWorld | null = null;
	private readonly driver: ScoreDriver = { along: 0, offset: 0, speed: 0, halfWidth: 0, halfLength: 0 };
	private readonly position = { x: 0, y: 0, z: 0 };
	private readonly velocity = { x: 0, y: 0, z: 0 };

	constructor(
		physicsWorld: PhysicsWorld,
		private readonly player: Player,
		private readonly traffic: TrafficLayer,
	) {
		super();
		physicsWorld.addPreStepCallback((dt) => this.step(dt));
	}

	get manual(): boolean {
		return this.player.settings.transmission === "manual";
	}

	/** Via em que se pontua; null = pista sem pontuação */
	setRoad(road: RoadWorld | null): void {
		this.finish("saida");
		if (road !== this.road) this.cruise.restart();
		this.road = road;
	}

	finish(end: RunEnd): void {
		this.report(this.run.finish(end));
	}

	/** Depois do trânsito, que apura os choques do quadro */
	update(): void {
		this.run.bonus = (this.interior ? BONUSES.interior : 1) * (this.manual ? BONUSES.manual : 1);
		const { hitImpulse } = this.traffic;
		if (hitImpulse > 0) this.report(this.run.hit(hitImpulse / this.player.getDefinition().physics.mass));
	}

	private step(dt: number): void {
		const { road, driver } = this;
		if (!road) return;
		const { origin, path, shape } = road;
		const { chassisBody } = this.player.physics;
		const { x, z } = chassisBody.getPosition(this.position);
		locateOnRoad(path, x + origin.x, z + origin.z, driver);
		driver.speed = speedAlong(path, driver.along, chassisBody.getLinearVelocity(this.velocity));
		const credits = this.cruise.step(dt, driver.along, driver.speed);
		if (credits > 0) this.onCruisePay?.(credits);
		if (!this.enabled) return;
		const { size } = this.player.getDefinition().physics;
		driver.halfLength = size.x / 2;
		driver.halfWidth = size.z / 2;
		const laneEdge = (shape.lanes * LANE_WIDTH) / 2;
		this.report(this.run.step(dt, driver, laneEdge, this.traffic.traffic?.flow.cars));
	}

	private report(result: RunResult | null): void {
		if (result) this.onEnd?.(result);
	}
}
