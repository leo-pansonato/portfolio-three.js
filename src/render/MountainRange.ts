import * as THREE from "three";
import type RoadWorld from "../world/RoadWorld";

/** Distância entre pontos da malha e metade do lado dela (m) */
const STEP = 160;
const HALF = 40 * STEP;
const LINE = (2 * HALF) / STEP + 1;

/** Resto sempre positivo: a casa de um índice numa grade que dá a volta */
function wrap(index: number): number {
	return ((index % LINE) + LINE) % LINE;
}

/**
 * Serras em volta do carro numa malha só. Os pontos são fixos no mundo: quando o carro anda um passo, a malha anda
 * junto e só a fileira nova é calculada, então nada ondula nem salta.
 */
export default class MountainRange {
	readonly mesh: THREE.Mesh;
	/** Centro da malha, em passos do mundo */
	private centerI = NaN;
	private centerJ = NaN;
	/** Alturas já calculadas, na casa `wrap(i), wrap(j)`, com o índice que cada casa guarda */
	private readonly known = new Int32Array(2 * LINE * LINE).fill(0x7fffffff);
	private readonly heights = new Float32Array(LINE * LINE);
	private readonly rises = new Float32Array(LINE * LINE);

	/** @param material de quem pediu, com o atributo `rise`: altura da serra sobre o relevo (m) */
	constructor(
		private readonly world: RoadWorld,
		material: THREE.Material,
	) {
		const geometry = new THREE.BufferGeometry();
		const points = LINE * LINE;
		for (const [name, size] of [
			["position", 3],
			["normal", 3],
			["rise", 1],
		] as const)
			geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(points * size), size));
		const indices: number[] = [];
		for (let i = 0; i + 1 < LINE; i++) {
			for (let j = 0; j + 1 < LINE; j++) {
				const corner = j + i * LINE;
				indices.push(corner, corner + 1, corner + LINE, corner + LINE, corner + 1, corner + LINE + 1);
			}
		}
		geometry.setIndex(indices);
		this.mesh = new THREE.Mesh(geometry, material);
		this.mesh.name = "mountains";
		this.mesh.frustumCulled = false;
		// depois de tudo o que pode cobri-las, antes do céu
		this.mesh.renderOrder = 900;
	}

	/** @param x posição do carro no mundo (m) */
	follow(x: number, z: number): void {
		const i = Math.round(x / STEP);
		const j = Math.round(z / STEP);
		if (i === this.centerI && j === this.centerJ) return;
		this.centerI = i;
		this.centerJ = j;
		this.mesh.position.set(i * STEP, 0, j * STEP);
		this.mesh.updateMatrix();
		this.fill();
	}

	private fill(): void {
		const { world, known, heights, rises, mesh, centerI, centerJ } = this;
		const { position, normal, rise } = mesh.geometry.attributes;
		const firstI = centerI - HALF / STEP;
		const firstJ = centerJ - HALF / STEP;
		for (let i = firstI; i < firstI + LINE; i++) {
			for (let j = firstJ; j < firstJ + LINE; j++) {
				const at = wrap(i) * LINE + wrap(j);
				if (known[2 * at] !== i || known[2 * at + 1] !== j) {
					known[2 * at] = i;
					known[2 * at + 1] = j;
					rises[at] = world.mountains.height(i * STEP, j * STEP);
					heights[at] = rises[at] + world.relief.height(i * STEP, j * STEP);
				}
				const point = (i - firstI) * LINE + j - firstJ;
				position.setXYZ(point, (i - centerI) * STEP, heights[at], (j - centerJ) * STEP);
				rise.setX(point, rises[at]);
			}
		}
		for (let i = 0, point = 0; i < LINE; i++) {
			for (let j = 0; j < LINE; j++, point++) {
				const [left, right] = [Math.max(0, i - 1), Math.min(LINE - 1, i + 1)];
				const [back, front] = [Math.max(0, j - 1), Math.min(LINE - 1, j + 1)];
				const slopeX =
					(position.getY(right * LINE + j) - position.getY(left * LINE + j)) / ((right - left) * STEP);
				const slopeZ =
					(position.getY(i * LINE + front) - position.getY(i * LINE + back)) / ((front - back) * STEP);
				const scale = 1 / Math.sqrt(1 + slopeX * slopeX + slopeZ * slopeZ);
				normal.setXYZ(point, -slopeX * scale, scale, -slopeZ * scale);
			}
		}
		for (const attribute of [position, normal, rise]) attribute.needsUpdate = true;
	}

	dispose(): void {
		this.mesh.removeFromParent();
		this.mesh.geometry.dispose();
	}
}
