import * as THREE from "three";
import VehiclePhysics from "./VehiclePhysics";

const UP = new THREE.Vector3(0, 1, 0);
/** Queda de teste (m) */
const DROP_HEIGHT = 1.5;
/** Capotamento de teste: velocidade para a frente e para a direita (m/s), altura (m), inclinação (rad) e giro (rad/s) */
const ROLL = { forward: 8, side: 16, height: 0.8, tilt: 0.9, spin: 2.5 };

export type Stunt = "drop" | "roll";

/** Solta o carro do alto ou o joga de lado já tombando, a partir de onde ele está; só para testar os impactos */
export function performStunt(physics: VehiclePhysics, stunt: Stunt): void {
	const body = physics.chassisBody;
	const position = body.getPosition(new THREE.Vector3());
	const still = new THREE.Vector3();
	if (stunt === "drop") {
		physics.restoreChassisState({
			position: position.addScaledVector(UP, DROP_HEIGHT),
			rotation: body.getRotation(new THREE.Quaternion()),
			linearVelocity: still,
			angularVelocity: still,
		});
		return;
	}
	const forward = physics.forwardDirection().clone().setY(0).normalize();
	const side = new THREE.Vector3().crossVectors(forward, UP);
	const heading = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(forward, UP, side));
	physics.restoreChassisState({
		position: position.addScaledVector(UP, ROLL.height),
		rotation: new THREE.Quaternion().setFromAxisAngle(forward, ROLL.tilt).multiply(heading),
		linearVelocity: forward.clone().multiplyScalar(ROLL.forward).addScaledVector(side, ROLL.side),
		angularVelocity: forward.clone().multiplyScalar(ROLL.spin),
	});
}
