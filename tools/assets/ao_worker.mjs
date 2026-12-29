/** Trabalhador da oclusão ambiente de build_models.mjs: lança os raios de uma faixa de pontos (memória compartilhada) */
import { workerData } from "node:worker_threads";
import * as THREE from "three";
import { MeshBVH } from "three-mesh-bvh";

const { soup, points, result, next, block, ao, groundY } = workerData;

const geometry = new THREE.BufferGeometry();
geometry.setAttribute("position", new THREE.BufferAttribute(soup.position, 3));
geometry.setIndex(new THREE.BufferAttribute(soup.index.slice(), 1));
const bvh = new MeshBVH(geometry, { maxLeafSize: 8 });

/** Direções com distribuição cosseno no hemisfério +Z (Hammersley) */
const directions = Array.from({ length: ao.rays }, (_, i) => {
	let radical = 0;
	for (let bits = i, f = 0.5; bits > 0; bits >>= 1, f /= 2) if (bits & 1) radical += f;
	const r = Math.sqrt((i + 0.5) / ao.rays);
	const phi = 2 * Math.PI * radical;
	return new THREE.Vector3(r * Math.cos(phi), r * Math.sin(phi), Math.sqrt(1 - r * r));
});

const ray = new THREE.Ray();
const n = new THREE.Vector3();
const t = new THREE.Vector3();
const b = new THREE.Vector3();
const count = points.length / 6;
for (let start = Atomics.add(next, 0, block); start < count; start = Atomics.add(next, 0, block)) {
	for (let i = start; i < Math.min(start + block, count); i++) {
		n.fromArray(points, i * 6 + 3);
		t.set(Math.abs(n.y) < 0.9 ? 0 : 1, Math.abs(n.y) < 0.9 ? 1 : 0, 0)
			.cross(n)
			.normalize();
		b.crossVectors(n, t);
		ray.origin.fromArray(points, i * 6).addScaledVector(n, ao.offset);
		let light = 0;
		for (const d of directions) {
			ray.direction.set(0, 0, 0).addScaledVector(t, d.x).addScaledVector(b, d.y).addScaledVector(n, d.z);
			if (bvh.raycastFirst(ray, THREE.DoubleSide, 0, ao.distance)) continue;
			const toGround = groundY === undefined ? -1 : (groundY - ray.origin.y) / ray.direction.y;
			light += toGround > 0 && toGround < ao.distance ? ao.groundTransmission : 1;
		}
		result[i] = light / directions.length;
	}
}
