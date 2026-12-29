import * as THREE from "three";

/**
 * Volumes que tapam a luz do céu no piso (veículo e caixas), reduzidos por quadro a uma pegada retangular:
 * `footprint` = centro (x, z) e direção do eixo local no piso (cos, sen);
 * `extent` = meias-larguras na pegada e alturas da base e do topo sobre o piso em y = 0 (m).
 */
export default class GroundOccluders {
	static readonly MAX = 8;

	readonly footprint = Array.from({ length: GroundOccluders.MAX }, () => new THREE.Vector4());
	readonly extent = Array.from({ length: GroundOccluders.MAX }, () => new THREE.Vector4());
	count = 0;

	private readonly axes = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
	private readonly half = [0, 0, 0];
	private readonly matrix = new THREE.Matrix4();

	begin(): void {
		this.count = 0;
	}

	/** Caixa orientada: o eixo mais vertical vira a altura, os outros dois a pegada */
	add(position: THREE.Vector3, quaternion: THREE.Quaternion, halfX: number, halfY: number, halfZ: number): void {
		if (this.count >= GroundOccluders.MAX) return;
		const { axes, half } = this;
		half[0] = halfX;
		half[1] = halfY;
		half[2] = halfZ;
		this.matrix.makeRotationFromQuaternion(quaternion).extractBasis(axes[0], axes[1], axes[2]);

		let up = 0;
		for (let i = 1; i < 3; i++) if (Math.abs(axes[i].y) > Math.abs(axes[up].y)) up = i;
		const a = (up + 1) % 3;
		const b = (up + 2) % 3;
		const length = Math.hypot(axes[a].x, axes[a].z);
		const reach = Math.abs(axes[0].y) * halfX + Math.abs(axes[1].y) * halfY + Math.abs(axes[2].y) * halfZ;

		this.footprint[this.count].set(position.x, position.z, axes[a].x / length, axes[a].z / length);
		this.extent[this.count].set(half[a], half[b], Math.max(position.y - reach, 0), Math.max(position.y + reach, 0));
		this.count++;
	}
}
