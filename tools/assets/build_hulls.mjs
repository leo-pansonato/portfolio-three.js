/**
 * Extrai o formato de colisão dos carros: `public/assets/models/<modelo>.glb` → `src/data/vehicles/hulls.json`.
 *
 * Cada carro vira dois sólidos convexos, carroceria e cabine, com poucos pontos tirados da silhueta (`shadow_proxy`).
 * Coordenadas do chassi (ADR-0002, m), simétricas entre os lados. Os retrovisores ficam de fora.
 *
 * Uso: cd tools/assets && node build_hulls.mjs (depois de build_models.mjs)
 */
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";
import * as THREE from "three";
import { ConvexHull } from "three/examples/jsm/math/ConvexHull.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
/**
 * offset: posição do modelo no chassi, como em `body.position` do catálogo; belt: onde a cabine começa; bottom: assoalho,
 * acima das peças que raspariam com a suspensão no fim de curso; side e cabin: meia largura da carroceria e da cabine, sem
 * os retrovisores (m, no chassi)
 */
const CARS = {
	bmw_m4_f82: { offset: [0.2, -0.66], belt: 0.24, bottom: -0.6, side: 0.935, cabin: 0.845 },
	mercedes_g63: { offset: [0, -0.66], belt: 0.36, bottom: -0.76, side: 0.99, cabin: 0.845 },
};
/** Para de juntar pontos quando o modelo passa menos que isto do sólido (m) */
const TOLERANCE = 0.025;
const MAX_POINTS = 80;

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });

async function silhouette(name, [x, y]) {
	const document = await io.read(path.join(ROOT, "public/assets/models", `${name}.glb`));
	const points = [];
	for (const node of document.getRoot().listNodes()) {
		const matrix = new THREE.Matrix4().fromArray(node.getWorldMatrix());
		for (const primitive of node.getMesh()?.listPrimitives() ?? []) {
			if (primitive.getMaterial().getName() !== "shadow_proxy") continue;
			const position = primitive.getAttribute("POSITION");
			for (let i = 0; i < position.getCount(); i++) {
				const v = new THREE.Vector3().fromArray(position.getElement(i, [])).applyMatrix4(matrix);
				// a frente do modelo é +Z; a do chassi, +X
				points.push(new THREE.Vector3(v.z + x, v.y + y, -v.x));
			}
		}
	}
	return points;
}

const mirrored = ({ x, y, z }) => [new THREE.Vector3(x, y, Math.abs(z)), new THREE.Vector3(x, y, -Math.abs(z))];

/** Distância do ponto para fora do sólido (m) */
const outside = (hull, point) => Math.max(...hull.faces.map((face) => face.distanceToPoint(point)));

/** Junta sempre o ponto que mais sobra para fora, aos pares, até o sólido conter a silhueta */
function simplify(points) {
	const extreme = (axis, sign) => points.reduce((best, p) => (sign * p[axis] > sign * best[axis] ? p : best));
	const chosen = ["x", "y", "z"].flatMap((axis) => [1, -1].flatMap((sign) => mirrored(extreme(axis, sign))));
	let error;
	let hull;
	for (;;) {
		hull = new ConvexHull().setFromPoints(chosen);
		const [far, distance] = points.reduce(
			(best, p) => {
				const d = outside(hull, p);
				return d > best[1] ? [p, d] : best;
			},
			[null, -Infinity],
		);
		error = distance;
		if (error < TOLERANCE || chosen.length >= MAX_POINTS) break;
		chosen.push(...mirrored(far));
	}
	const corners = new Map();
	for (const face of hull.faces) {
		let edge = face.edge;
		do {
			const corner = edge
				.head()
				.point.toArray()
				.map((n) => Math.round(n * 1000) / 1000 + 0);
			corners.set(corner.join(), corner);
			edge = edge.next;
		} while (edge !== face.edge);
	}
	return { points: [...corners.values()].flat(), error };
}

const hulls = {};
for (const [name, { offset, belt, bottom, side, cabin: cabinSide }] of Object.entries(CARS)) {
	const points = (await silhouette(name, offset)).map(
		(p) => new THREE.Vector3(p.x, Math.max(bottom, p.y), Math.max(-side, Math.min(side, p.z))),
	);
	const cabin = points.filter((p) => p.y > belt && Math.abs(p.z) < cabinSide);
	const parts = { body: points.filter((p) => p.y <= belt), cabin };
	hulls[name] = {};
	for (const [part, source] of Object.entries(parts)) {
		const all = new ConvexHull().setFromPoints(source);
		const shell = [
			...new Set(
				all.faces.flatMap((f) => [f.edge.head().point, f.edge.next.head().point, f.edge.prev.head().point]),
			),
		];
		const { points: result, error } = simplify(shell);
		hulls[name][part] = result;
		const box = new THREE.Box3().setFromPoints(shell);
		console.log(
			name,
			part,
			`${result.length / 3} pontos, erro ${(1000 * error).toFixed(0)} mm`,
			box.min
				.toArray()
				.map((n) => n.toFixed(2))
				.join(),
			box.max
				.toArray()
				.map((n) => n.toFixed(2))
				.join(),
		);
	}
}
writeFileSync(path.join(ROOT, "src/data/vehicles/hulls.json"), `${JSON.stringify(hulls)}\n`);
