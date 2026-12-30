import { describe, expect, it } from "vitest";
import { testTrack } from "../../src/data/world/testTrack";
import { bmwF82 } from "../../src/data/vehicles/bmwF82";
import { mercedesG63 } from "../../src/data/vehicles/mercedesG63";
import FlatSurface from "../../src/world/FlatSurface";
import { buildRoadCollider, buildRoadMesh } from "../../src/world/road/roadMesh";
import { buildRoadStrip } from "../../src/world/road/RoadStrip";
import RoadSurface from "../../src/world/road/RoadSurface";
import { createSurfaceSample } from "../../src/world/SurfaceProbe";
import { TrackPilot } from "../support/trackPilot";
import { createTrackRig, placeOnRoad } from "../support/trackRig";

describe.each([
	["bmw_f82", bmwF82],
	["mercedes_g63", mercedesG63],
])("volta na pista de prova (%s)", (_id, definition) => {
	it("a 54 km/h, completa a volta sem sair do asfalto e com as quatro rodas no chão", async () => {
		const { rig, strip } = await createTrackRig(definition);
		const pilot = new TrackPilot(strip, rig);
		const wheels = rig.physics.telemetry.wheels;
		let rowsDone = 0;
		let farthest = 0;
		let airborne = 0;
		let time = 0;
		for (; time < 130 && rowsDone < strip.rows; time += 1 / 60) {
			const row = pilot.row;
			pilot.step(15);
			rig.steps(1);
			rowsDone += (pilot.row - row + strip.rows) % strip.rows;
			// o carro nasce fora do eixo
			if (rowsDone > 60) farthest = Math.max(farthest, Math.abs(pilot.offset));
			if (wheels.some((wheel) => !wheel.inContact)) airborne++;
		}
		expect(rowsDone).toBe(strip.rows);
		expect(farthest + definition.physics.size.z / 2).toBeLessThan(strip.halfWidth);
		expect(airborne).toBe(0);
		rig.dispose();
	}, 20000);

	it("no meio da rampa, a carga das rodas soma o peso e o carro acompanha a inclinação", async () => {
		const { rig, strip } = await createTrackRig(definition);
		// a subida constante de 12% vai de 884 a 896 m
		placeOnRoad(rig, strip, 890, 0, 1.3);
		// o pedal de freio, parado, engata a ré
		rig.input.handbrake = true;
		rig.steps(90);
		const q = rig.snapshot().quaternion;
		const pitch = Math.asin(2 * (q.x * q.y + q.w * q.z));
		expect(Math.tan(pitch)).toBeGreaterThan(0.08);
		const load = rig.physics.telemetry.wheels.reduce((sum, wheel) => sum + wheel.suspensionForce, 0);
		expect(load / (definition.physics.mass * 9.82)).toBeCloseTo(1, 1);
		rig.dispose();
	});
});

it("capotado no morro, o chassi para sobre a via e não a atravessa", async () => {
	const { rig, strip } = await createTrackRig(bmwF82);
	const top = [...strip.heights].reduce((best, h, i, all) => (h > all[best] ? i : best), 0);
	const row = Math.floor(top / strip.columns);
	placeOnRoad(rig, strip, row * strip.rowStep, 0, 2);
	rig.physics.chassisBody.setRotation({ x: 1, y: 0, z: 0, w: 0 });
	rig.steps(240);
	const { position } = rig.snapshot();
	expect(position.y).toBeGreaterThan(strip.heights[top]);
	rig.dispose();
});

describe("malhas da pista", () => {
	const strip = buildRoadStrip(testTrack);
	const surface = new RoadSurface(strip, new FlatSurface(1000));
	const sample = createSurfaceSample();

	/** Extremos de malha − piso (m), nos centros dos triângulos */
	function gap({ positions, indices }: ReturnType<typeof buildRoadMesh>): [number, number] {
		let [low, high] = [Infinity, -Infinity];
		for (let i = 0; i < indices.length; i += 3) {
			const [x, y, z] = [0, 1, 2].map(
				(axis) =>
					(positions[indices[i] * 3 + axis] +
						positions[indices[i + 1] * 3 + axis] +
						positions[indices[i + 2] * 3 + axis]) /
					3,
			);
			surface.sample(x, z, 100, sample);
			if (sample.height < 0.02) continue;
			low = Math.min(low, y - sample.height);
			high = Math.max(high, y - sample.height);
		}
		return [low, high];
	}

	it("o desenho fica a menos de 1 cm do piso que as rodas sentem", () => {
		const [low, high] = gap(buildRoadMesh(strip, 2));
		expect(low).toBeGreaterThan(-0.01);
		expect(high).toBeLessThan(0.01);
	});

	it("a malha do chassi fica sempre abaixo do piso das rodas", () => {
		const [low, high] = gap(buildRoadCollider(strip));
		expect(high).toBeLessThan(-0.01);
		expect(low).toBeGreaterThan(-0.09);
	});

	it("os triângulos apontam para cima", () => {
		const { positions, indices } = buildRoadMesh(strip, 2);
		for (let i = 0; i < indices.length; i += 3) {
			const [a, b, c] = [indices[i] * 3, indices[i + 1] * 3, indices[i + 2] * 3];
			const up =
				(positions[b + 2] - positions[a + 2]) * (positions[c] - positions[a]) -
				(positions[b] - positions[a]) * (positions[c + 2] - positions[a + 2]);
			expect(up).toBeGreaterThan(0);
		}
	});
});
