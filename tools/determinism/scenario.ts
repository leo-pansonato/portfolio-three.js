import * as math from "../../src/core/math";
import { random } from "../../src/core/random";
import { LandscapeId } from "../../src/data/biomes/biomes";
import { VEHICLE_DEFINITIONS } from "../../src/data/vehicles";
import { COUNTRY_ROAD } from "../../src/data/world/roads";
import RoadWorld from "../../src/world/RoadWorld";
import { DriveInput, idleInput } from "../../test/support/sim";
import { createTrackRig } from "../../test/support/trackRig";
import { createVehicleRig, VehicleRig } from "../../test/support/vehicleRig";

/** Comandos e duração de cada trecho (passos de 1/60 s) */
const SCRIPT: readonly (readonly [Partial<DriveInput>, number])[] = [
	[{ throttle: true }, 240],
	[{ throttle: true, right: true }, 90],
	[{ throttle: true, left: true }, 90],
	[{ brake: true, left: true }, 60],
	[{ handbrake: true, right: true }, 60],
	[{ throttle: true }, 120],
	[{ brake: true }, 240],
];
/** Onde o carro começa na pista de prova (m): pé da subida, crista e areia */
const TRACK_STARTS = [870, 960, 1290];
const STEPS_PER_MARK = 60;

/** FNV-1a sobre os bits de cada número: um bit diferente muda o resultado */
class Fingerprint {
	private readonly value = new Float64Array(1);
	private readonly words = new Uint32Array(this.value.buffer);
	private hash = 0x811c9dc5;

	add(...numbers: number[]): void {
		for (const number of numbers) {
			this.value[0] = number;
			for (const word of this.words) this.hash = Math.imul(this.hash ^ word, 0x01000193);
		}
	}

	toString(): string {
		return (this.hash >>> 0).toString(16).padStart(8, "0");
	}
}

/** Dirige o roteiro e devolve a impressão acumulada a cada segundo: a primeira diferente mostra onde divergiu */
function drive(rig: VehicleRig): string[] {
	const marks: string[] = [];
	const fingerprint = new Fingerprint();
	let step = 0;
	for (const [input, steps] of SCRIPT) {
		Object.assign(rig.input, idleInput(), input);
		rig.steps(steps, () => {
			const { position: p, velocity: v, quaternion: q } = rig.snapshot();
			fingerprint.add(p.x, p.y, p.z, v.x, v.y, v.z, q.x, q.y, q.z, q.w);
			if (++step % STEPS_PER_MARK === 0) marks.push(fingerprint.toString());
		});
	}
	rig.dispose();
	return marks;
}

function numbers(): string[] {
	const fingerprint = new Fingerprint();
	for (let i = -20000; i <= 20000; i++) {
		const x = i / 1000;
		fingerprint.add(math.sin(x), math.cos(x), math.tan(x), math.atan(x), math.atan2(x, 1 - x), math.exp(x));
		fingerprint.add(math.log(Math.abs(x)), math.pow(Math.abs(x), 0.85), math.hypot(x, 3), Math.sqrt(Math.abs(x)));
		fingerprint.add(random(7, 1, i, -i, 0));
	}
	return [fingerprint.toString()];
}

/** Estrada gerada: via e terreno em volta de cada parada, uma marca por parada */
function generatedRoad(landscape: LandscapeId): string[] {
	const marks: string[] = [];
	const fingerprint = new Fingerprint();
	const world = new RoadWorld(
		20261231,
		{
			add: (chunk) => {
				if (chunk.kind !== "road") return fingerprint.add(...chunk.grid.heights, ...chunk.grid.normals);
				fingerprint.add(...chunk.strip.axis, ...chunk.strip.heights);
			},
			remove: () => {},
		},
		COUNTRY_ROAD,
		landscape,
	);
	for (const x of [0, 1500, 3000, 6000]) {
		world.path.extendTo(x);
		world.follow(x, world.path.axis[4 * world.path.rowAt(x) + 1]);
		while (world.build());
		marks.push(fingerprint.toString());
	}
	return marks;
}

/** Impressão digital da simulação neste motor de JavaScript, por cenário */
export async function run(): Promise<Record<string, string[]>> {
	const results: Record<string, string[]> = {
		"matemática e sorteio": numbers(),
		"estrada gerada": generatedRoad("campo"),
		"deserto gerado": generatedRoad("deserto"),
	};
	for (const [id, definition] of Object.entries(VEHICLE_DEFINITIONS)) {
		results[`${id}, plano`] = drive(await createVehicleRig(definition));
		for (const start of TRACK_STARTS) {
			const { rig, strip } = await createTrackRig(definition);
			const row = Math.round(start / strip.rowStep);
			const [x, z, rightX, rightZ] = strip.axis.subarray(row * 4, row * 4 + 4);
			const y = strip.heights[row * strip.columns + (strip.columns - 1) / 2] + 0.5;
			rig.physics.placeOnSurface({ x, y, z }, { x: rightZ, z: -rightX });
			results[`${id}, pista a ${start} m`] = drive(rig);
		}
	}
	return results;
}
