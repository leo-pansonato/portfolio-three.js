/**
 * Compila os modelos de veículo para o jogo (P3-1/P3-2): `assets-src/` → `public/assets/models/*.glb`.
 *
 * 1. Junta as primitivas por material (materiais iguais com nomes diferentes contam como um), já no espaço do modelo.
 *    Partes móveis (volante, ponteiros) ficam em nós próprios `part_*`, com o eixo de giro em +Z local, para o motorista.
 *    Variantes de equipamento sobrepostas à visível (`skip` em models.json) ficam de fora.
 * 2. Descarta atributos sem uso (UVs extras, tangentes sem normal map, cores todas brancas) e primitivas invisíveis.
 * 3. Assa oclusão ambiente por vértice (`_AO`, 0–1) por raios contra a geometria opaca; vidros não ocluem.
 * 4. Gera `shadow_proxy`: a silhueta opaca simplificada, só posição, única malha a projetar sombra.
 * 5. Gera `<modelo>.light.glb`, o carro de luz da abertura: vincos e bordas reais como linhas e um casco opaco simples.
 * 6. Texturas em WebP sem perda com lado máximo de 1024 px; geometria quantizada e comprimida (EXT_meshopt_compression).
 *
 * Uso: cd tools/assets && npm install && node build_models.mjs [modelo...]
 */
import { readFileSync, statSync } from "node:fs";
import { availableParallelism } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import { Document, NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTMeshoptCompression } from "@gltf-transform/extensions";
import { copyToDocument, prune, quantize, reorder, textureCompress, weldPrimitive } from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";
import * as THREE from "three";

const TOOL_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(TOOL_DIR, "../..");
const MAX_TEXTURE = 1024;
/** Raios por vértice, alcance (m) e afastamento da superfície (m) da oclusão ambiente */
const AO = { rays: 128, distance: 4, offset: 0.004, groundTransmission: 0.45 };
/** Erro máximo da silhueta de sombra em relação ao tamanho do modelo (padrão) */
const SHADOW_ERROR = 0.004;

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
	"meshopt.decoder": MeshoptDecoder,
	"meshopt.encoder": MeshoptEncoder,
});

/** Chave do material sem o nome: cópias com nomes diferentes viram uma só */
function materialKey(material, roles) {
	const role = roles[material.getName()];
	const texture = (t, info) => (t ? [t.getURI(), info.getTexCoord(), info.getWrapS(), info.getWrapT()] : null);
	const extensions = material.listExtensions().map((e) => {
		const values = {};
		for (const name of Object.getOwnPropertyNames(Object.getPrototypeOf(e))) {
			if (!name.startsWith("get") || name.includes("TextureInfo") || name === "getDefaults") continue;
			const value = e[name]();
			values[name] = value && typeof value === "object" && !Array.isArray(value) ? value.getURI?.() : value;
		}
		return [e.extensionName, values];
	});
	return JSON.stringify([
		role ?? null,
		material.getAlphaMode(),
		material.getAlphaCutoff(),
		material.getDoubleSided(),
		material.getBaseColorFactor(),
		material.getMetallicFactor(),
		material.getRoughnessFactor(),
		material.getEmissiveFactor(),
		material.getNormalScale(),
		material.getOcclusionStrength(),
		texture(material.getBaseColorTexture(), material.getBaseColorTextureInfo()),
		texture(material.getMetallicRoughnessTexture(), material.getMetallicRoughnessTextureInfo()),
		texture(material.getNormalTexture(), material.getNormalTextureInfo()),
		texture(material.getEmissiveTexture(), material.getEmissiveTextureInfo()),
		texture(material.getOcclusionTexture(), material.getOcclusionTextureInfo()),
		extensions.sort((a, b) => a[0].localeCompare(b[0])),
	]);
}

function textureInfos(material) {
	const pairs = [
		[material.getBaseColorTexture(), material.getBaseColorTextureInfo()],
		[material.getMetallicRoughnessTexture(), material.getMetallicRoughnessTextureInfo()],
		[material.getNormalTexture(), material.getNormalTextureInfo()],
		[material.getEmissiveTexture(), material.getEmissiveTextureInfo()],
		[material.getOcclusionTexture(), material.getOcclusionTextureInfo()],
	];
	return pairs.filter(([texture]) => texture).map(([, info]) => info);
}

const isInvisible = (material) => material.getAlphaMode() !== "OPAQUE" && material.getBaseColorFactor()[3] === 0;

/** Eixo local do nó mais alinhado à direção do motorista (−Z do modelo), já em espaço do modelo */
function driverAxis(node) {
	const q = new THREE.Quaternion(...node.getWorldRotation());
	let best = null;
	for (const axis of [
		[1, 0, 0],
		[0, 1, 0],
		[0, 0, 1],
	]) {
		const v = new THREE.Vector3(...axis).applyQuaternion(q);
		if (!best || Math.abs(v.z) > Math.abs(best.z)) best = v;
	}
	return best.z > 0 ? best.negate() : best;
}

/** Copia uma primitiva para arrays no espaço do modelo (ou da parte) */
function readPrimitive(primitive, matrix, config, materialName) {
	const position = primitive.getAttribute("POSITION");
	const count = position.getCount();
	const normalMatrix = new THREE.Matrix3().getNormalMatrix(matrix);
	const flip = matrix.determinant() < 0;
	const material = primitive.getMaterial();
	const infos = textureInfos(material);
	const uvSet = infos.length ? infos[0].getTexCoord() : -1;
	if (infos.some((info) => info.getTexCoord() !== uvSet))
		throw new Error(`${materialName}: UVs diferentes por textura`);
	const uv = uvSet >= 0 ? primitive.getAttribute(`TEXCOORD_${uvSet}`) : null;
	const tangent = material.getNormalTexture() ? primitive.getAttribute("TANGENT") : null;
	const normal = primitive.getAttribute("NORMAL");
	const color = primitive.getAttribute("COLOR_0");

	const out = {
		count,
		position: new Float32Array(count * 3),
		normal: new Float32Array(count * 3),
		uv: uv ? new Float32Array(count * 2) : null,
		tangent: tangent ? new Float32Array(count * 4) : null,
		color: null,
		index: null,
	};
	const v = new THREE.Vector3();
	const e = [];
	let white = true;
	const colors = color ? new Float32Array(count * 3) : null;
	for (let i = 0; i < count; i++) {
		v.fromArray(position.getElement(i, e))
			.applyMatrix4(matrix)
			.toArray(out.position, i * 3);
		v.fromArray(normal.getElement(i, e))
			.applyMatrix3(normalMatrix)
			.normalize()
			.toArray(out.normal, i * 3);
		if (uv) {
			uv.getElement(i, e);
			out.uv[i * 2] = e[0];
			out.uv[i * 2 + 1] = e[1];
		}
		if (tangent) {
			tangent.getElement(i, e);
			const w = e[3];
			v.fromArray(e)
				.transformDirection(matrix)
				.toArray(out.tangent, i * 4);
			out.tangent[i * 4 + 3] = w;
		}
		if (colors) {
			color.getElement(i, e);
			for (let c = 0; c < 3; c++) {
				colors[i * 3 + c] = e[c];
				if (e[c] < 0.996) white = false;
			}
		}
	}
	if (colors && !white) out.color = colors;
	const indices = primitive.getIndices();
	const length = indices ? indices.getCount() : count;
	out.index = new Uint32Array(length);
	for (let i = 0; i < length; i++) out.index[i] = indices ? indices.getScalar(i) : i;
	if (flip) for (let i = 0; i < length; i += 3) [out.index[i], out.index[i + 1]] = [out.index[i + 1], out.index[i]];
	return out;
}

function mergeChunks(chunks) {
	const count = chunks.reduce((n, c) => n + c.count, 0);
	const pick = (name, size, fill) => {
		if (!chunks.some((c) => c[name])) return null;
		const out = new Float32Array(count * size).fill(fill);
		let offset = 0;
		for (const c of chunks) {
			if (c[name]) out.set(c[name], offset * size);
			offset += c.count;
		}
		return out;
	};
	const index = new Uint32Array(chunks.reduce((n, c) => n + c.index.length, 0));
	let base = 0;
	let cursor = 0;
	for (const c of chunks) {
		for (const i of c.index) index[cursor++] = i + base;
		base += c.count;
	}
	return {
		count,
		index,
		position: pick("position", 3, 0),
		normal: pick("normal", 3, 0),
		uv: pick("uv", 2, 0),
		tangent: pick("tangent", 4, 1),
		color: pick("color", 3, 1),
	};
}

const shared = (Type, values) => {
	const out = new Type(new SharedArrayBuffer(values.length * Type.BYTES_PER_ELEMENT));
	out.set(values);
	return out;
};

/** Oclusão ambiente por vértice (1 = céu livre) contra a geometria opaca; o piso deixa passar parte da luz (rebatida) */
async function bakeAmbientOcclusion(groups, groundY) {
	const soup = mergeChunks(groups.filter((g) => g.occluder).map((g) => g.worldData));
	const ids = new Map();
	const unique = [];
	const pointOf = groups.map(({ worldData: { position, normal, count } }) => {
		const out = new Uint32Array(count);
		for (let i = 0; i < count; i++) {
			const p = [0, 1, 2].map((k) => position[i * 3 + k]);
			const n = [0, 1, 2].map((k) => normal[i * 3 + k]);
			const key = `${p.map((x) => Math.round(x * 2000))},${n.map((x) => Math.round(x * 12))}`;
			let id = ids.get(key);
			if (id === undefined) {
				id = ids.size;
				ids.set(key, id);
				unique.push(...p, ...n);
			}
			out[i] = id;
		}
		return out;
	});
	const workerData = {
		soup: { position: shared(Float32Array, soup.position), index: shared(Uint32Array, soup.index) },
		points: shared(Float32Array, unique),
		result: shared(Float32Array, new Float32Array(ids.size)),
		next: shared(Int32Array, [0]),
		block: 512,
		ao: AO,
		groundY,
	};
	const threads = Math.max(1, Math.floor(availableParallelism() / 2));
	await Promise.all(
		Array.from(
			{ length: threads },
			() =>
				new Promise((resolve, reject) => {
					const worker = new Worker(new URL("./ao_worker.mjs", import.meta.url), { workerData });
					worker.on("error", reject);
					worker.on("exit", (code) => (code ? reject(new Error(`ao_worker saiu com ${code}`)) : resolve()));
				}),
		),
	);
	groups.forEach((group, g) => {
		group.ao = Float32Array.from(pointOf[g], (id) => workerData.result[id]);
	});
}

/** Silhueta opaca soldada por posição e simplificada */
function shadowProxy(groups, triangles, maxError = SHADOW_ERROR) {
	const soup = mergeChunks(groups.filter((g) => g.occluder).map((g) => g.worldData));
	const seen = new Map();
	const positions = [];
	const remap = new Uint32Array(soup.count);
	for (let i = 0; i < soup.count; i++) {
		const p = [soup.position[i * 3], soup.position[i * 3 + 1], soup.position[i * 3 + 2]];
		const key = p.map((x) => Math.round(x * 2000)).join();
		let id = seen.get(key);
		if (id === undefined) {
			id = positions.length / 3;
			seen.set(key, id);
			positions.push(...p);
		}
		remap[i] = id;
	}
	const index = [];
	for (let i = 0; i < soup.index.length; i += 3) {
		const [x, y, z] = [remap[soup.index[i]], remap[soup.index[i + 1]], remap[soup.index[i + 2]]];
		if (x !== y && y !== z && x !== z) index.push(x, y, z);
	}
	const position = new Float32Array(positions);
	const target = Math.min(index.length, triangles * 3);
	let [simplified, error] = MeshoptSimplifier.simplify(new Uint32Array(index), position, 3, target, maxError, [
		"Prune",
	]);
	if (simplified.length > target * 1.5) {
		[simplified, error] = MeshoptSimplifier.simplifySloppy(
			new Uint32Array(index),
			position,
			3,
			null,
			target,
			maxError,
		);
	}
	console.log(`  sombra: ${index.length / 3} -> ${simplified.length / 3} triângulos (erro ${error.toFixed(4)})`);
	return { position, index: simplified };
}

/** Vinco: ângulo mínimo entre faces (graus); oclusão mínima dos vértices (descarta o interior) */
const EDGE = { angle: 32, minAo: 0.3 };

/** Vincos e bordas da geometria visível por fora, dos contornos maiores para os menores até `budget` segmentos */
function featureEdges(groups, budget, minSize) {
	const ids = new Map();
	const positions = [];
	const open = [];
	const edges = new Map();
	const a = new THREE.Vector3();
	const b = new THREE.Vector3();
	const c = new THREE.Vector3();
	for (const { worldData, ao } of groups) {
		const local = Array.from({ length: worldData.count }, (_, i) => {
			const p = worldData.position.subarray(i * 3, i * 3 + 3);
			const key = Array.from(p, (x) => Math.round(x * 1000)).join();
			if (!ids.has(key)) {
				ids.set(key, positions.length / 3);
				positions.push(...p);
				open.push(0);
			}
			const id = ids.get(key);
			open[id] = Math.max(open[id], ao[i]);
			return id;
		});
		for (let t = 0; t < worldData.index.length; t += 3) {
			const face = [0, 1, 2].map((k) => local[worldData.index[t + k]]);
			if (new Set(face).size < 3) continue;
			[a, b, c].forEach((v, k) => v.fromArray(positions, face[k] * 3));
			const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
			for (let k = 0; k < 3; k++) {
				const [i, j] = [face[k], face[(k + 1) % 3]].sort((x, y) => x - y);
				const key = i * 4194304 + j;
				if (!edges.has(key)) edges.set(key, { i, j, normals: [] });
				edges.get(key).normals.push(normal);
			}
		}
	}
	const limit = Math.cos((EDGE.angle * Math.PI) / 180);
	const kept = [...edges.values()].filter(
		({ i, j, normals }) =>
			Math.min(open[i], open[j]) > EDGE.minAo &&
			(normals.length === 1 || normals.some((n) => Math.abs(n.dot(normals[0])) < limit)),
	);

	// contornos: segmentos ligados entre si, medidos pela diagonal da caixa que os contém
	const parent = positions.map((_, i) => i);
	const root = (i) => {
		while (parent[i] !== i) i = parent[i] = parent[parent[i]];
		return i;
	};
	for (const { i, j } of kept) parent[root(i)] = root(j);
	const contours = new Map();
	for (const edge of kept) {
		const key = root(edge.i);
		if (!contours.has(key)) contours.set(key, { box: new THREE.Box3(), edges: [] });
		const contour = contours.get(key);
		contour.edges.push(edge);
		contour.box.expandByPoint(a.fromArray(positions, edge.i * 3)).expandByPoint(b.fromArray(positions, edge.j * 3));
	}
	const size = ({ box }) => box.min.distanceTo(box.max);
	const chosen = [];
	for (const contour of [...contours.values()].sort((x, y) => size(y) - size(x))) {
		if (size(contour) < minSize) break;
		if (chosen.length + contour.edges.length <= budget) chosen.push(...contour.edges);
	}
	const used = new Map();
	const position = [];
	const index = [];
	for (const { i, j } of chosen)
		for (const id of [i, j]) {
			if (!used.has(id)) {
				used.set(id, position.length / 3);
				position.push(...positions.slice(id * 3, id * 3 + 3));
			}
			index.push(used.get(id));
		}
	return { position: new Float32Array(position), index: new Uint32Array(index) };
}

/** Carro de luz da abertura: linhas dos vincos e um casco opaco (vidros incluídos) que esconde as de trás */
async function writeLightModel(groups, config, output) {
	const { edges: budget, minEdge, triangles, error } = config.light;
	const doc = new Document();
	const buffer = doc.createBuffer();
	const scene = doc.createScene();
	doc.getRoot().setDefaultScene(scene);
	const add = (name, { position, index }, mode) => {
		const accessor = (array, type) => doc.createAccessor().setBuffer(buffer).setType(type).setArray(array);
		const primitive = doc
			.createPrimitive()
			.setMode(mode)
			.setMaterial(doc.createMaterial(name))
			.setIndices(accessor(index, "SCALAR"))
			.setAttribute("POSITION", accessor(position, "VEC3"));
		scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(primitive)));
	};
	const edges = featureEdges(groups, budget, minEdge);
	add("light_edges", edges, 1);
	const shell = shadowProxy(
		groups.map((g) => ({ ...g, occluder: true })),
		triangles,
		error,
	);
	add("light_shell", shell, 4);
	await doc.transform(prune({ keepAttributes: true }), quantize({ quantizePosition: 14 }));
	doc.createExtension(EXTMeshoptCompression)
		.setRequired(true)
		.setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
	await io.write(output, doc);
	console.log(`  luz: ${edges.index.length / 2} segmentos, ${(statSync(output).size / 1e3).toFixed(0)} kB`);
}

async function build(name, config) {
	const started = Date.now();
	const source = await io.read(path.join(ROOT, config.source));
	const doc = new Document();
	// extensões de material (verniz, especular…) só são gravadas se declaradas no documento de destino
	for (const extension of source.getRoot().listExtensionsUsed()) doc.createExtension(extension.constructor);
	const buffer = doc.createBuffer();
	const scene = doc.createScene(name);
	const groups = new Map();
	const parts = new Map();
	const partOf = new Map(Object.entries(config.parts).flatMap(([part, nodes]) => nodes.map((node) => [node, part])));
	const hidden = (config.skip ?? []).map((pattern) => new RegExp(pattern));
	let sourcePrimitives = 0;

	for (const node of source.getRoot().listNodes()) {
		if (!node.getMesh() || hidden.some((pattern) => pattern.test(node.getName()))) continue;
		const partName = partOf.get(node.getName()) ?? null;
		const world = new THREE.Matrix4().fromArray(node.getWorldMatrix());
		if (partName && !parts.has(partName)) {
			const quaternion = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), driverAxis(node));
			const pivot = new THREE.Vector3(...node.getWorldTranslation());
			parts.set(partName, new THREE.Matrix4().compose(pivot, quaternion, new THREE.Vector3(1, 1, 1)));
		}
		const local = partName ? parts.get(partName).clone().invert().multiply(world) : world;
		for (const primitive of node.getMesh().listPrimitives()) {
			sourcePrimitives++;
			const material = primitive.getMaterial();
			if (isInvisible(material)) continue;
			const chunk = readPrimitive(primitive, local, config, material.getName());
			for (const [suffix, piece] of splitTire(chunk, material, config)) {
				const key = `${partName}|${suffix}|${materialKey(material, config.materials)}`;
				if (!groups.has(key)) groups.set(key, { part: partName, material, suffix, chunks: [] });
				groups.get(key).chunks.push(piece);
			}
		}
	}

	const list = [...groups.values()];
	for (const group of list) {
		group.data = mergeChunks(group.chunks);
		group.occluder = group.material.getAlphaMode() !== "BLEND";
		group.worldData = group.data;
		if (!group.part) continue;
		const matrix = parts.get(group.part);
		const normalMatrix = new THREE.Matrix3().getNormalMatrix(matrix);
		const v = new THREE.Vector3();
		const position = new Float32Array(group.data.position.length);
		const normal = new Float32Array(position.length);
		for (let i = 0; i < group.data.count; i++) {
			v.fromArray(group.data.position, i * 3)
				.applyMatrix4(matrix)
				.toArray(position, i * 3);
			v.fromArray(group.data.normal, i * 3)
				.applyMatrix3(normalMatrix)
				.toArray(normal, i * 3);
		}
		group.worldData = { count: group.data.count, index: group.data.index, position, normal };
	}
	await bakeAmbientOcclusion(list, config.groundY);

	const materialMap = copyToDocument(doc, source, [...new Set(list.map((g) => g.material))]);
	const accessor = (array, type) => doc.createAccessor().setBuffer(buffer).setType(type).setArray(array);
	const nodes = new Map();
	const nodeFor = (part) => {
		if (nodes.has(part)) return nodes.get(part);
		// a quantização altera a matriz do nó que tem a malha: partes móveis guardam o pivô num nó pai
		const node = doc.createNode(part ? `${part}_mesh` : "body").setMesh(doc.createMesh(`${part ?? "body"}_mesh`));
		if (part) {
			const position = new THREE.Vector3();
			const quaternion = new THREE.Quaternion();
			parts.get(part).decompose(position, quaternion, new THREE.Vector3());
			const pivot = doc.createNode(`part_${part}`);
			pivot.setTranslation(position.toArray()).setRotation(quaternion.toArray()).addChild(node);
			scene.addChild(pivot);
		} else scene.addChild(node);
		nodes.set(part, node);
		return node;
	};
	for (const group of list) {
		const { data } = group;
		let material = materialMap.get(group.material);
		const role = config.materials[group.material.getName()];
		if (group.suffix === "tire") {
			material = material.clone().setName("tire");
		} else if (role) material.setName(role);
		const primitive = doc
			.createPrimitive()
			.setMaterial(material)
			.setIndices(accessor(data.index, "SCALAR"))
			.setAttribute("POSITION", accessor(data.position, "VEC3"))
			.setAttribute("NORMAL", accessor(data.normal, "VEC3"));
		for (const info of textureInfos(material)) info.setTexCoord(0);
		if (data.uv) primitive.setAttribute("TEXCOORD_0", accessor(data.uv, "VEC2"));
		if (data.tangent) primitive.setAttribute("TANGENT", accessor(data.tangent, "VEC4"));
		if (data.color) primitive.setAttribute("COLOR_0", accessor(data.color, "VEC3"));
		const ao = new Uint8Array(data.count);
		for (let i = 0; i < data.count; i++) ao[i] = Math.round(group.ao[i] * 255);
		primitive.setAttribute("_AO", accessor(ao, "SCALAR").setNormalized(true));
		weldPrimitive(primitive);
		nodeFor(group.part).getMesh().addPrimitive(primitive);
	}

	const proxy = shadowProxy(list, config.shadowTriangles, config.shadowError);
	const proxyPrimitive = doc
		.createPrimitive()
		.setMaterial(doc.createMaterial("shadow_proxy"))
		.setIndices(accessor(proxy.index, "SCALAR"))
		.setAttribute("POSITION", accessor(proxy.position, "VEC3"));
	scene.addChild(
		doc.createNode("shadow_proxy").setMesh(doc.createMesh("shadow_proxy_mesh").addPrimitive(proxyPrimitive)),
	);

	doc.getRoot().setDefaultScene(scene);
	await doc.transform(
		prune({ keepAttributes: true, keepLeaves: true }),
		textureCompress({
			encoder: sharp,
			targetFormat: "webp",
			resize: [MAX_TEXTURE, MAX_TEXTURE],
			lossless: true,
			effort: 6,
		}),
		reorder({ encoder: MeshoptEncoder, target: "size" }),
		quantize({
			quantizePosition: 16,
			quantizeNormal: 10,
			quantizeTexcoord: 14,
			quantizeColor: 8,
			pattern: /^(?!_AO)/,
		}),
	);
	doc.createExtension(EXTMeshoptCompression)
		.setRequired(true)
		.setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
	const output = path.join(ROOT, config.output);
	await io.write(output, doc);

	await writeLightModel(list, config, output.replace(/\.glb$/, ".light.glb"));

	const triangles = list.reduce((n, g) => n + g.data.index.length / 3, 0);
	console.log(
		`${name}: ${sourcePrimitives} -> ${list.length} primitivas, ${triangles} triângulos, ` +
			`${(statSync(output).size / 1e6).toFixed(2)} MB, ${((Date.now() - started) / 1000).toFixed(0)} s`,
	);
}

/** Vértices usados pela primitiva; na roda, separa também a banda de rodagem e o flanco (raio externo) do material metálico único da roda */
function splitTire(chunk, material, config) {
	if (!config.tireRadius || material.getName() !== "iron.001") return [["", compact(chunk, chunk.index)]];
	const radius = (i) => Math.hypot(chunk.position[i * 3 + 1], chunk.position[i * 3 + 2]);
	const tire = [];
	const rest = [];
	for (let i = 0; i < chunk.index.length; i += 3) {
		const triangle = [chunk.index[i], chunk.index[i + 1], chunk.index[i + 2]];
		const isTire = Math.max(...triangle.map(radius)) > config.tireRadius + 0.006;
		(isTire ? tire : rest).push(...triangle);
	}
	const pieces = [];
	if (rest.length) pieces.push(["", compact(chunk, rest)]);
	if (tire.length) pieces.push(["tire", compact(chunk, tire)]);
	return pieces;
}

function compact(chunk, index) {
	const ids = [...new Set(index)];
	const remap = new Map(ids.map((id, i) => [id, i]));
	const take = (array, size) => {
		if (!array) return null;
		const out = new Float32Array(ids.length * size);
		ids.forEach((id, i) => out.set(array.subarray(id * size, id * size + size), i * size));
		return out;
	};
	return {
		count: ids.length,
		index: new Uint32Array(index.map((id) => remap.get(id))),
		position: take(chunk.position, 3),
		normal: take(chunk.normal, 3),
		uv: take(chunk.uv, 2),
		tangent: take(chunk.tangent, 4),
		color: take(chunk.color, 3),
	};
}

const models = JSON.parse(readFileSync(path.join(TOOL_DIR, "models.json"), "utf8"));
const selected = process.argv.slice(2);
for (const [name, config] of Object.entries(models)) {
	if (!selected.length || selected.includes(name)) await build(name, config);
}
