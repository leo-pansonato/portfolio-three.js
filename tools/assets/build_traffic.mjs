/**
 * Compila os carros do trânsito: `public/assets/models/<modelo>.glb` → `<modelo>.traffic.glb`.
 *
 * Versão leve do próprio modelo do jogo, para dezenas de cópias na tela: sem interior nem texturas, em três níveis de
 * detalhe (`near_*`, `far_*` e `mini_*`) e junta em poucas primitivas (`paint`, `trim`, `glass`, `light`), cada uma desenhada de uma vez para todos os carros.
 * A cor do material e a oclusão ambiente vão nas cores dos vértices. `shadow` é a silhueta que projeta sombra.
 *
 * Uso: cd tools/assets && node build_traffic.mjs (depois de build_models.mjs)
 */
import { statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Document, NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTMeshoptCompression } from "@gltf-transform/extensions";
import { prune, quantize, reorder } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import * as THREE from "three";

const MODELS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../public/assets/models");
/** Oclusão média abaixo da qual um triângulo está dentro do carro e não se vê */
const HIDDEN_AO = 0.1;
const LAMP_GLASS = new Set(["ARm4_glass_head_tinted", "G-class_glass.004"]);
/** Triângulos por primitiva e erro máximo em relação ao tamanho do modelo: `near` ao lado do jogador, `mini` além de 120 m */
const CARS = {
	near: { paint: [9000, 0.003], trim: [7000, 0.004], glass: [900, 0.004], light: [900, 0.004] },
	far: { paint: [1300, 0.02], trim: [900, 0.03], glass: [160, 0.03], light: [120, 0.03], shadow: [500, 0.05] },
	mini: { paint: [240, 0.06], trim: [200, 0.08], light: [120, 0.03] },
};
/** No nível mais simples, os vidros vão junto com o resto */
const sourcesOf = (detail, kind) => (detail === "mini" && kind === "trim" ? ["trim", "glass"] : [kind]);
const WHEEL = { near: { trim: [1500, 0.01] }, far: { trim: [260, 0.08] }, mini: { trim: [48, 0.15] } };

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
	"meshopt.decoder": MeshoptDecoder,
	"meshopt.encoder": MeshoptEncoder,
});

function kindOf(name, blend) {
	if (name === "shadow_proxy") return "shadow";
	if (name === "paint") return "paint";
	if (name === "brake_light" || name === "brake_light_center") return "light";
	// opaco, o vidro dos faróis e lanternas esconderia a luz
	if (LAMP_GLASS.has(name)) return null;
	return blend ? "glass" : "trim";
}

/** Cor do material; os que têm imagem são fibra de carbono, telas e logotipos: escuros de longe */
function colorOf(material, kind) {
	if (kind === "paint" || kind === "light") return [1, 1, 1];
	if (kind === "glass") return [0.012, 0.014, 0.016];
	if (material.getBaseColorTexture()) return [0.04, 0.04, 0.04];
	return material.getBaseColorFactor().slice(0, 3);
}

/** Simplifica juntando vértices por posição; depois cada canto volta ao vértice com a normal mais próxima da face */
function simplify({ positions, normals, index }, triangles, error) {
	const target = Math.min(index.length, triangles * 3);
	// vértices no mesmo lugar com normais diferentes prenderiam a simplificação: um ponto para todos eles
	const remap = MeshoptSimplifier.generatePositionRemap(new Float32Array(positions), 3);
	const points = new Map();
	const twins = [];
	for (const i of new Set(index)) {
		if (!points.has(remap[i])) points.set(remap[i], twins.push([]) - 1);
		twins[points.get(remap[i])].push(i);
	}
	const position = new Float32Array(twins.flatMap(([i]) => positions.slice(3 * i, 3 * i + 3)));
	const welded = Uint32Array.from(index, (i) => points.get(remap[i]));
	let [result] = MeshoptSimplifier.simplify(welded, position, 3, target, error, ["Prune"]);
	if (result.length > 1.3 * target)
		[result] = MeshoptSimplifier.simplifySloppy(welded, position, 3, null, target, 3 * error);
	const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
	const out = [];
	for (let t = 0; t < result.length; t += 3) {
		const face = [...result.subarray(t, t + 3)];
		[a, b, c].forEach((v, k) => v.fromArray(position, 3 * face[k]));
		const normal = b.sub(a).cross(c.sub(a)).normalize();
		const match = (i) => normal.x * normals[3 * i] + normal.y * normals[3 * i + 1] + normal.z * normals[3 * i + 2];
		for (const point of face) out.push(twins[point].reduce((best, i) => (match(i) > match(best) ? i : best)));
	}
	return out;
}

/** Junta malhas numa só */
function merge(sources) {
	const out = { positions: [], normals: [], colors: [], index: [] };
	for (const { positions, normals, colors, index } of sources) {
		const base = out.positions.length / 3;
		out.positions = out.positions.concat(positions);
		out.normals = out.normals.concat(normals);
		out.colors = out.colors.concat(colors);
		out.index = out.index.concat(index.map((i) => i + base));
	}
	return out;
}

async function build(name, budgets) {
	const source = await io.read(path.join(MODELS, `${name}.glb`));
	const wanted = new Set(Object.values(budgets).flatMap((parts) => Object.keys(parts)));
	const kinds = new Map();
	for (const node of source.getRoot().listNodes()) {
		const matrix = new THREE.Matrix4().fromArray(node.getWorldMatrix());
		const normalMatrix = new THREE.Matrix3().getNormalMatrix(matrix);
		for (const primitive of node.getMesh()?.listPrimitives() ?? []) {
			const material = primitive.getMaterial();
			const kind = kindOf(material.getName(), material.getAlphaMode() === "BLEND");
			if (!wanted.has(kind)) continue;
			const out = kinds.get(kind) ?? { positions: [], normals: [], colors: [], index: [] };
			kinds.set(kind, out);
			const [position, normal, ao] = ["POSITION", "NORMAL", "_AO"].map((key) => primitive.getAttribute(key));
			const color = colorOf(material, kind);
			const base = out.positions.length / 3;
			const v = new THREE.Vector3();
			for (let i = 0; i < position.getCount(); i++) {
				out.positions.push(...v.fromArray(position.getElement(i, [])).applyMatrix4(matrix).toArray());
				if (normal) v.fromArray(normal.getElement(i, [])).applyMatrix3(normalMatrix).normalize();
				out.normals.push(...v.toArray());
				const shade = ao && kind !== "light" ? 0.25 + 0.75 * ao.getScalar(i) : 1;
				out.colors.push(...color.map((c) => c * shade));
			}
			const indices = primitive.getIndices();
			for (let t = 0; t < indices.getCount(); t += 3) {
				const face = [0, 1, 2].map((k) => indices.getScalar(t + k));
				const open = !ao || face.reduce((sum, i) => sum + ao.getScalar(i), 0) / 3 > HIDDEN_AO;
				if (open || kind === "light") out.index.push(...face.map((i) => i + base));
			}
		}
	}

	const doc = new Document();
	const buffer = doc.createBuffer();
	const scene = doc.createScene(name);
	const summary = [];
	for (const [detail, parts] of Object.entries(budgets)) {
		for (const [kind, budget] of Object.entries(parts)) {
			const source = merge(sourcesOf(detail, kind).flatMap((name) => kinds.get(name) ?? []));
			const index = simplify(source, ...budget);
			const { positions, normals, colors } = source;
			const used = new Map();
			for (const i of index) if (!used.has(i)) used.set(i, used.size);
			const take = (values) => new Float32Array([...used.keys()].flatMap((i) => values.slice(3 * i, 3 * i + 3)));
			const accessor = (array, type) => doc.createAccessor().setBuffer(buffer).setType(type).setArray(array);
			const label = `${detail}_${kind}`;
			const primitive = doc
				.createPrimitive()
				.setMaterial(doc.createMaterial(label))
				.setIndices(
					accessor(
						Uint32Array.from(index, (i) => used.get(i)),
						"SCALAR",
					),
				)
				.setAttribute("POSITION", accessor(take(positions), "VEC3"));
			if (kind !== "shadow") primitive.setAttribute("NORMAL", accessor(take(normals), "VEC3"));
			if (kind !== "shadow" && kind !== "light")
				primitive.setAttribute("COLOR_0", accessor(take(colors), "VEC3"));
			scene.addChild(doc.createNode(label).setMesh(doc.createMesh(label).addPrimitive(primitive)));
			summary.push(`${label} ${index.length / 3}`);
		}
	}
	doc.getRoot().setDefaultScene(scene);
	await doc.transform(
		prune({ keepAttributes: true }),
		reorder({ encoder: MeshoptEncoder, target: "size" }),
		quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeColor: 8 }),
	);
	doc.createExtension(EXTMeshoptCompression)
		.setRequired(true)
		.setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
	const output = path.join(MODELS, `${name}.traffic.glb`);
	await io.write(output, doc);
	console.log(`${name}: ${summary.join(", ")} triângulos, ${(statSync(output).size / 1e3).toFixed(0)} kB`);
}

await build("bmw_m4_f82", CARS);
await build("mercedes_g63", CARS);
await build("wheel", WHEEL);
