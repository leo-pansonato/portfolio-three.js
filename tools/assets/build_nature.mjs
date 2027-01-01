/* global window */
/**
 * Compila plantas e pedras (`nature/nature.json`) em `public/assets/nature/<nome>.glb`, leves para desenhar aos milhares:
 *
 * - árvore: tronco simplificado e copa em quadros cruzados com fotos de maços dela; de longe, um quadro com 8 vistas;
 * - planta baixa: três quadros cruzados;
 * - sólidos: a malha simplificada em um ou dois níveis.
 *
 * As fotos são feitas pela placa de vídeo, num Chrome sem janela. Cada nó do resultado é `<variante>_<parte>`, com partes
 * `near`, `cards`, `low` e `far` (as medidas do quadro de longe vão em `extras`).
 *
 * Uso: cd tools/assets && npm install && node build_nature.mjs <pasta com os itens baixados> [nome…]
 */
import { Buffer } from "node:buffer";
import { mkdirSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Document, NodeIO } from "@gltf-transform/core";
import { EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization } from "@gltf-transform/extensions";
import { dedup, prune, quantize, reorder } from "@gltf-transform/functions";
import { MeshoptEncoder } from "meshoptimizer";
import { chromium } from "playwright-core";
import sharp from "sharp";

const TOOLS = path.dirname(fileURLToPath(import.meta.url));
const OUTPUT = path.resolve(TOOLS, "../../public/assets/nature");
/** Lado da textura de um sólido (px) */
const SOLID_TEXTURE = 1024;
const TYPES = { ".js": "text/javascript", ".mjs": "text/javascript", ".html": "text/html", ".gltf": "model/gltf+json" };

const [source, ...only] = process.argv.slice(2);
if (!source) throw new Error("Uso: node build_nature.mjs <pasta com os itens baixados> [nome…]");
const SOURCE = path.resolve(source);
const recipes = Object.entries(JSON.parse(readFileSync(path.join(TOOLS, "nature/nature.json"), "utf8")));

const PAGE = `<!doctype html><script type="importmap">{"imports":{
	"three":"/tools/node_modules/three/build/three.module.js",
	"three/addons/":"/tools/node_modules/three/examples/jsm/",
	"meshoptimizer/simplifier":"/tools/node_modules/meshoptimizer/meshopt_simplifier.js"
}}</script><script type="module" src="/tools/nature/bake.js"></script>`;

/** Só lê destas duas pastas */
const server = createServer((request, response) => {
	const { pathname } = new URL(request.url, "http://localhost");
	if (pathname === "/") return response.setHeader("content-type", "text/html").end(PAGE);
	const [, root, ...rest] = decodeURIComponent(pathname).split("/");
	const folder = { tools: TOOLS, source: SOURCE }[root];
	const file = folder && path.join(folder, ...rest);
	if (!file?.startsWith(folder + path.sep)) return response.writeHead(404).end();
	try {
		const body = readFileSync(file);
		response.setHeader("content-type", TYPES[path.extname(file)] ?? "application/octet-stream").end(body);
	} catch {
		response.writeHead(404).end();
	}
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({
	channel: "chrome",
	args: ["--use-angle=d3d11", "--enable-gpu", "--force_high_performance_gpu"],
});
await MeshoptEncoder.ready;
mkdirSync(OUTPUT, { recursive: true });

function findTexture(folder, pattern) {
	const gltf = JSON.parse(readFileSync(path.join(SOURCE, folder, `${folder}_1k.gltf`), "utf8"));
	const image = gltf.images.find(({ uri }) => pattern.test(uri));
	return image && path.join(SOURCE, folder, image.uri);
}

async function build(name, recipe) {
	const folder = recipe.source;
	const page = await browser.newPage();
	page.on("pageerror", (error) => console.error(name, error.message));
	await page.goto(`${origin}/`);
	await page.waitForFunction(() => window.ready);
	const alphaMaps = Object.fromEntries(
		Object.entries(recipe.alphaMaps ?? {}).map(([material, file]) => [
			material,
			`/source/${folder}/textures/${file}`,
		]),
	);
	const result = await page.evaluate((input) => window.bake(input), {
		...recipe,
		alphaMaps,
		url: `/source/${folder}/${folder}_1k.gltf`,
	});
	await page.close();

	const document = new Document();
	document.createExtension(EXTTextureWebP).setRequired(true);
	const buffer = document.createBuffer();
	const scene = document.createScene(name);
	const texture = async (label, image) =>
		document
			.createTexture(label)
			.setMimeType("image/webp")
			.setImage(await image.webp({ quality: 84, alphaQuality: 90, effort: 6, smartSubsample: true }).toBuffer());
	const sheet = async (label, sheetData) => {
		if (!sheetData) return null;
		const { width, height, data } = sheetData;
		const image = sharp(Buffer.from(data, "base64"), { raw: { width, height, channels: 4 } });
		return document
			.createMaterial(label)
			.setAlphaMode("MASK")
			.setAlphaCutoff(0.5)
			.setDoubleSided(true)
			.setRoughnessFactor(1)
			.setMetallicFactor(0)
			.setBaseColorTexture(await texture(label, image));
	};
	const cards = await sheet("cards", result.cards);
	const far = await sheet("far", result.far);

	const solids = new Map();
	const solidMaterial = async (label) => {
		if (!solids.has(label)) {
			// o nome do material diz de quais imagens ele é
			const color =
				findTexture(folder, new RegExp(`${label}_diff`)) ?? findTexture(folder, /(branch|[0-9]|bush)_diff/);
			const normal = color.replace("_diff_", "_nor_gl_");
			const load = (file) => sharp(file).resize(SOLID_TEXTURE, SOLID_TEXTURE);
			solids.set(
				label,
				document
					.createMaterial(label)
					.setRoughnessFactor(0.95)
					.setMetallicFactor(0)
					.setBaseColorTexture(await texture(`${label}_color`, load(color)))
					.setNormalTexture(await texture(`${label}_normal`, load(normal))),
			);
		}
		return solids.get(label);
	};
	const primitive = (mesh, material) => {
		const accessor = (type, array) => document.createAccessor().setType(type).setArray(array).setBuffer(buffer);
		return document
			.createPrimitive()
			.setIndices(accessor("SCALAR", Uint16Array.from(mesh.indices)))
			.setAttribute("POSITION", accessor("VEC3", Float32Array.from(mesh.positions)))
			.setAttribute("NORMAL", accessor("VEC3", Float32Array.from(mesh.normals)))
			.setAttribute("TEXCOORD_0", accessor("VEC2", Float32Array.from(mesh.uvs)))
			.setMaterial(material);
	};
	const addNode = (label, primitives, extras = {}) => {
		const mesh = document.createMesh(label);
		for (const item of primitives) mesh.addPrimitive(item);
		scene.addChild(document.createNode(label).setMesh(mesh).setExtras(extras));
	};
	let report = "";
	for (const [index, { size, solids: parts, cards: crown, impostor }] of result.variants.entries()) {
		const counts = [];
		for (const [level, label] of ["near", "low"].entries()) {
			const primitives = [];
			for (const { material, levels } of parts)
				if (levels[level]) primitives.push(primitive(levels[level], await solidMaterial(material)));
			if (primitives.length === 0) continue;
			addNode(`${index}_${label}`, primitives, { size });
			counts.push(parts.reduce((sum, { levels }) => sum + (levels[level]?.indices.length ?? 0) / 3, 0));
		}
		if (crown) {
			addNode(`${index}_cards`, [primitive(crown, cards)], { size });
			counts.push(crown.indices.length / 3);
		}
		if (impostor) {
			const { radius, bottom, height, ...frames } = impostor;
			const quad = {
				positions: [
					-radius,
					bottom,
					0,
					radius,
					bottom,
					0,
					radius,
					bottom + height,
					0,
					-radius,
					bottom + height,
					0,
				],
				normals: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1],
				uvs: [0, 1, 1, 1, 1, 0, 0, 0],
				indices: [0, 1, 2, 0, 2, 3],
			};
			addNode(`${index}_far`, [primitive(quad, far)], { size, ...frames });
		}
		report += ` ${counts.join("+")}`;
	}
	console.log(`${name}: triângulos por variante:${report}`);
	await document.transform(
		dedup(),
		prune({ keepExtras: true }),
		reorder({ encoder: MeshoptEncoder, target: "size" }),
		quantize({ quantizePosition: 14, quantizeNormal: 10, pattern: /^(POSITION|NORMAL)$/ }),
	);
	document
		.createExtension(EXTMeshoptCompression)
		.setRequired(true)
		.setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
	const io = new NodeIO()
		.registerExtensions([EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization])
		.registerDependencies({ "meshopt.encoder": MeshoptEncoder });
	const file = path.join(OUTPUT, `${name}.glb`);
	await io.write(file, document);
	console.log(`${name}: ${(statSync(file).size / 1e3).toFixed(0)} KB`);
}

try {
	for (const [name, recipe] of recipes) if (only.length === 0 || only.includes(name)) await build(name, recipe);
} finally {
	await browser.close();
	server.close();
}
