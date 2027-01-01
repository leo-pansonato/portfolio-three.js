import * as THREE from "three";

/** Giro entre um tufo e o seguinte (rad): o ângulo áureo, que não alinha nenhum par */
const TURN = 2.4;
/** Distância do tufo mais afastado ao meio da moita, em larguras de um tufo */
const SPREAD = 1.5;
/** Cada quadro de folhas do modelo compilado: vértices e índices, um quadro depois do outro */
const CARD = { vertices: 4, indices: 6 };

/**
 * Moita: vários tufos numa malha só, em volta do original. Cobre mais chão com as mesmas instâncias; quem chama é dono
 * da geometria
 * @param tuft planta feita só de quadros cruzados
 * @param cards quantos quadros cada tufo mantém, a começar pelo do meio: o que pesa no capim é o número de vértices
 * @param width fator sobre a largura
 */
export function createClump(tuft: THREE.BufferGeometry, cards: readonly number[], width = 1): THREE.BufferGeometry {
	tuft.computeBoundingBox();
	const { min, max } = tuft.boundingBox!;
	const side = Math.max(max.x - min.x, max.z - min.z);
	const available = tuft.getAttribute("position").count / CARD.vertices;
	const kept = cards.map((count) => Math.min(count, available));
	const total = kept.reduce((sum, count) => sum + count, 0);
	const places = kept.map((_, i) => {
		// os de fora são mais baixos: a moita não vira um bloco
		const scale = 1 - 0.5 * Math.sqrt(i / kept.length);
		const away = SPREAD * side * Math.sqrt(i / Math.max(1, kept.length - 1));
		return new THREE.Matrix4()
			.makeRotationY(TURN * 1.7 * i)
			.scale(new THREE.Vector3(width * scale, scale, width * scale))
			.setPosition(away * Math.cos(TURN * i), 0, away * Math.sin(TURN * i));
	});
	const clump = new THREE.BufferGeometry();
	for (const name of ["position", "normal", "uv"]) {
		const { itemSize, array } = tuft.getAttribute(name);
		const values = new Float32Array(total * CARD.vertices * itemSize);
		let at = 0;
		kept.forEach((count, i) => {
			const copy = new THREE.BufferAttribute(
				Float32Array.from(array.subarray(0, count * CARD.vertices * itemSize)),
				itemSize,
			);
			if (name === "position") copy.applyMatrix4(places[i]);
			if (name === "normal") copy.transformDirection(places[i]);
			values.set(copy.array, at);
			at += copy.array.length;
		});
		clump.setAttribute(name, new THREE.BufferAttribute(values, itemSize));
	}
	const index = tuft.getIndex()!;
	const indices = new Uint16Array(total * CARD.indices);
	for (let i = 0; i < indices.length; i++)
		indices[i] = index.getX(i % CARD.indices) + CARD.vertices * Math.floor(i / CARD.indices);
	clump.setIndex(new THREE.BufferAttribute(indices, 1));
	return clump;
}
