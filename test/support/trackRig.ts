import { testTrack } from "../../src/data/world/testTrack";
import { VehicleDefinition } from "../../src/data/vehicles/types";
import FlatSurface from "../../src/world/FlatSurface";
import { buildRoadCollider } from "../../src/world/road/roadMesh";
import { buildRoadStrip, RoadStrip } from "../../src/world/road/RoadStrip";
import RoadSurface from "../../src/world/road/RoadSurface";
import { createVehicleRig, VehicleRig } from "./vehicleRig";

/** Veículo na pista de prova, montada como em Environment (piso das rodas e malha do chassi), assentado na largada */
export async function createTrackRig(definition: VehicleDefinition): Promise<{ rig: VehicleRig; strip: RoadStrip }> {
	const strip = buildRoadStrip(testTrack);
	const rig = await createVehicleRig(definition, 1 / 60, 1000, new RoadSurface(strip, new FlatSurface(1000)));
	const { positions, indices } = buildRoadCollider(strip);
	const road = rig.physicsWorld.createRigidBody({ type: "static", position: { x: 0, y: 0, z: 0 } });
	rig.physicsWorld.createTrimeshCollider(road, positions, indices);
	rig.steps(60);
	return { rig, strip };
}

/** Põe o carro na via, a `s` m do começo e `d` m do eixo, alinhado a ela (m, m/s) */
export function placeOnRoad(rig: VehicleRig, strip: RoadStrip, s: number, d: number, above: number, speed = 0): void {
	const { axis, columns, heights, rows, rowStep } = strip;
	const row = Math.round(s / rowStep) % rows;
	const [x, z, rightX, rightZ] = axis.subarray(row * 4, row * 4 + 4);
	const y = heights[row * columns + (columns - 1) / 2] + above;
	const yaw = Math.atan2(-rightX, rightZ);
	rig.physics.restoreChassisState({
		position: { x: x + d * rightX, y, z: z + d * rightZ },
		rotation: { x: 0, y: -Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) },
		linearVelocity: { x: speed * Math.cos(yaw), y: 0, z: speed * Math.sin(yaw) },
		angularVelocity: { x: 0, y: 0, z: 0 },
	});
}
