import * as THREE from "three";

/** Recua (x, z) m todos os pontos de um atributo cujas três primeiras componentes são uma posição no mundo */
export function shiftPoints(attribute: THREE.BufferAttribute, x: number, z: number): void {
	const { array, itemSize } = attribute;
	for (let i = 0; i < array.length; i += itemSize) {
		array[i] -= x;
		array[i + 2] -= z;
	}
	attribute.clearUpdateRanges();
	attribute.addUpdateRange(0, array.length);
	attribute.needsUpdate = true;
}
