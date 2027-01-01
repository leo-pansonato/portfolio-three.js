import type { VehicleBuild } from "../../data/vehicles/build";
import { PART_KINDS } from "../../data/vehicles/parts";
import { TUNING_KINDS } from "../../data/vehicles/tuning";
import { VehicleDefinition } from "../../data/vehicles/types";
import type { PhysicsWorld } from "../../physics/PhysicsWorld";
import { buildVehicle } from "./buildVehicle";
import { measureFigures, VehicleFigures } from "./figures";

/** Mede cada montagem uma vez só, uma por vez e em fatias, sem travar a tela */
export default class FiguresCache {
	private readonly measured = new Map<string, Promise<VehicleFigures>>();
	private queue: Promise<unknown> = Promise.resolve();

	/**
	 * @param createWorld mundo vazio, com passo de 1/60 s; quem mede o descarta
	 * @param rest devolve a vez à tela entre duas fatias
	 */
	constructor(
		private readonly createWorld: () => Promise<PhysicsWorld>,
		private readonly rest: () => Promise<void>,
	) {}

	get(vehicleId: string, stock: Readonly<VehicleDefinition>, build: VehicleBuild): Promise<VehicleFigures> {
		const { parts, tuning } = build;
		const key = [
			vehicleId,
			...PART_KINDS.map((kind) => parts[kind]),
			...TUNING_KINDS.map((kind) => tuning[kind]),
		].join();
		let figures = this.measured.get(key);
		if (!figures) {
			figures = this.queue.then(() => this.measure(buildVehicle(stock, build)));
			this.queue = figures.catch(() => this.measured.delete(key));
			this.measured.set(key, figures);
		}
		return figures;
	}

	private async measure(definition: VehicleDefinition): Promise<VehicleFigures> {
		const world = await this.createWorld();
		try {
			const steps = measureFigures(world, definition);
			let step = steps.next();
			while (!step.done) {
				await this.rest();
				step = steps.next();
			}
			return step.value;
		} finally {
			world.dispose();
		}
	}
}
