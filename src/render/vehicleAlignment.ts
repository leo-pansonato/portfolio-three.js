import * as THREE from "three";
import { Vec3, VehicleDefinition } from "../data/vehicles/types";

const offset = new THREE.Vector3();
const FORWARD = new THREE.Vector3(1, 0, 0);

/** Põe a carroceria na pose do chassi mais o ajuste do modelo (posição em eixos locais, rotação em rad) */
export function alignBody(
	body: THREE.Object3D,
	position: Readonly<THREE.Vector3>,
	rotation: Readonly<THREE.Quaternion>,
	adjustments: { readonly position: Vec3; readonly rotation: Vec3 },
): void {
	body.position.copy(position);
	body.quaternion.copy(rotation);
	offset.set(adjustments.position.x, adjustments.position.y, adjustments.position.z);
	body.position.add(offset.applyQuaternion(body.quaternion));
	rotate(body, adjustments.rotation);
}

/** Põe a roda `index` na pose dela; as do lado direito (índices ímpares) são espelhadas */
export function alignWheel(
	index: number,
	wheel: THREE.Object3D,
	position: Readonly<THREE.Vector3>,
	rotation: Readonly<THREE.Quaternion>,
	adjustments: { readonly rotation: Vec3 } | null,
): void {
	wheel.position.copy(position);
	wheel.quaternion.copy(rotation);
	if (index % 2 === 1) wheel.rotateY(Math.PI);
	if (adjustments) rotate(wheel, adjustments.rotation);
}

/** Giro que inclina a roda `index` pela cambagem, em torno da frente do carro */
export function camberTilt(index: number, { alignment }: VehicleDefinition): THREE.Quaternion {
	const { front, rear } = alignment.current.camber;
	return new THREE.Quaternion().setFromAxisAngle(FORWARD, (index % 2 === 1 ? 1 : -1) * (index < 2 ? front : rear));
}

function rotate(object: THREE.Object3D, { x, y, z }: Vec3): void {
	object.rotateX(x);
	object.rotateY(y);
	object.rotateZ(z);
}
