/**
 * Monta a garagem: `public/assets/garage/garage.glb` e `garagem.hdr`, a vista do meio dela, que vira o céu "garagem".
 *
 * A luz é calculada aqui, por vértice: as lâmpadas direto, com sombra dos móveis, mais um rebatimento e uma luz média pelos outros. Ela vai na cor
 * do vértice (linear, dividida por `maxLight`), e o jogo só a lê. As medidas ficam em `src/data/world/garage.json`.
 *
 * Uso: cd tools/assets && npm install && node build_garage.mjs <pasta com os itens baixados> <pasta para o .hdr>
 *      node build_sky.mjs <pasta>/garagem.hdr ../../public/textures/sky
 */
import { Buffer } from "node:buffer";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Document, NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTMeshoptCompression, EXTTextureWebP } from "@gltf-transform/extensions";
import { prune, quantize, reorder } from "@gltf-transform/functions";
import { MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const [source, hdrFolder] = process.argv.slice(2);
if (!source || !hdrFolder) throw new Error("Uso: node build_garage.mjs <pasta dos itens> <pasta para o .hdr>");
const {
	room,
	bays,
	gate,
	lamps: tubes,
	maxLight,
	lampRadiance,
	daylightRadiance,
} = JSON.parse(readFileSync(path.join(ROOT, "src/data/world/garage.json"), "utf8"));
const [BACK, FRONT] = room.x;
const [LEFT, RIGHT] = room.z;
const TOP = room.height;
/** Distância entre vértices das paredes e do piso (m) */
const GRID = 0.3;
/** Até onde vai o piso do lado de fora dos portões (m) */
const OUTSIDE = 16;

// ---------- materiais: cor média refletida (para a luz rebatida) e como desenhar ----------
const photo = (item, kind) => {
	const file = path.join(source, item, "textures", `${item}_${kind}`);
	return existsSync(file) ? file : path.join(source, item, `${item}_${kind}`);
};
const MATERIALS = {
	floor: { albedo: 0.12, item: "garage_floor", size: "2k", tile: 4, roughness: 0.42, grade: [0.35, 0.8] },
	wall: { albedo: 0.2, item: "concrete_wall_008", size: "2k", tile: 4, roughness: 1, grade: [0.4, 0.72] },
	shutter: { albedo: 0.3, item: "painted_metal_shutter", size: "2k", tile: 2.2, roughness: 1, grade: [1, 0.8] },
	dark: { albedo: 0.05, color: [0.045, 0.048, 0.055], roughness: 0.6 },
	ceiling: { albedo: 0.1, color: [0.1, 0.102, 0.108], roughness: 0.9 },
	accent: { albedo: 0.2, color: [0.9, 0.16, 0.015], roughness: 0.5 },
	paint: { albedo: 0.5, color: [0.55, 0.55, 0.52], roughness: 0.55 },
	metal_tool_chest: { albedo: 0.2, item: "metal_tool_chest", size: "1k", texture: 512, roughness: 1, metal: true },
	steel_frame_shelves_01: { albedo: 0.2, item: "steel_frame_shelves_01", size: "1k", texture: 512, metal: true },
	old_tyre: { albedo: 0.05, item: "old_tyre", size: "1k", texture: 512 },
	lamp: { albedo: 0, unlit: true },
	outside: { albedo: 0, unlit: true },
};

// ---------- geometria ----------
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => a.map((x) => x / Math.hypot(...a));

/** nó → material → malha em construção */
const nodes = new Map();
function surfaceOf(node, material) {
	if (!nodes.has(node)) nodes.set(node, new Map());
	const meshes = nodes.get(node);
	if (!meshes.has(material)) meshes.set(material, { position: [], normal: [], uv: [], index: [], self: [] });
	return meshes.get(material);
}

/** Retângulo de `origin` ao longo de `u` e `v`, visto do lado de u × v; a foto é medida em metros */
function quad(node, material, origin, u, v) {
	const mesh = surfaceOf(node, material);
	const [lengthU, lengthV] = [Math.hypot(...u), Math.hypot(...v)];
	const { tile = 1, unlit } = MATERIALS[material];
	const [nu, nv] = [lengthU, lengthV].map((length) => (unlit ? 1 : Math.max(1, Math.round(length / GRID))));
	const normal = unit(cross(u, v));
	const first = mesh.position.length / 3;
	for (let j = 0; j <= nv; j++) {
		for (let i = 0; i <= nu; i++) {
			const point = add(add(origin, u, i / nu), v, j / nv);
			mesh.position.push(...point);
			mesh.normal.push(...normal);
			// a mesma foto contínua em faces vizinhas: a coordenada sai do mundo
			const [s, t] = Math.abs(normal[1]) > 0.5 ? [point[0], point[2]] : [point[0] + point[2], -point[1]];
			mesh.uv.push(s / tile, t / tile);
			mesh.self.push(-1);
		}
	}
	for (let j = 0; j < nv; j++) {
		for (let i = 0; i < nu; i++) {
			const a = first + j * (nu + 1) + i;
			const c = a + nu + 1;
			mesh.index.push(a, a + 1, c + 1, a, c + 1, c);
		}
	}
}

function box(node, material, [x0, y0, z0], [x1, y1, z1]) {
	const [x, y, z] = [x1 - x0, y1 - y0, z1 - z0];
	quad(node, material, [x0, y1, z1], [x, 0, 0], [0, 0, -z]);
	quad(node, material, [x0, y0, z0], [x, 0, 0], [0, 0, z]);
	quad(node, material, [x1, y0, z1], [0, 0, -z], [0, y, 0]);
	quad(node, material, [x0, y0, z0], [0, 0, z], [0, y, 0]);
	quad(node, material, [x0, y0, z1], [x, 0, 0], [0, y, 0]);
	quad(node, material, [x1, y0, z0], [-x, 0, 0], [0, y, 0]);
}

/** Parede em faixas: rodapé escuro, um friso e concreto. `from` no chão; `along` para a direita de quem olha */
function wall(from, along, top = TOP) {
	for (const [material, low, high] of [
		["dark", 0, 1],
		["accent", 1, 1.05],
		["wall", 1.05, top],
	])
		quad("room", material, add(from, [0, low, 0]), along, [0, high - low, 0]);
}

/** Corpos que fazem sombra: caixas [mínimo, máximo, material] */
const solids = [];
const solidBox = (material, low, high) => {
	box("room", material, low, high);
	solids.push([low, high, material]);
};

quad("room", "floor", [BACK, 0, RIGHT], [OUTSIDE - BACK, 0, 0], [0, 0, LEFT - RIGHT]);
quad("room", "ceiling", [BACK, TOP, LEFT], [FRONT - BACK, 0, 0], [0, 0, RIGHT - LEFT]);
wall([BACK, 0, RIGHT], [0, 0, LEFT - RIGHT]);
wall([BACK, 0, LEFT], [FRONT - BACK, 0, 0]);
wall([FRONT, 0, RIGHT], [BACK - FRONT, 0, 0]);
// parede dos portões: pilares entre eles e uma verga por cima
const openings = [...bays].sort((a, b) => a - b).map((z) => [z - gate.width / 2, z + gate.width / 2]);
let edge = LEFT;
for (const [low, high] of [...openings, [RIGHT, RIGHT]]) {
	wall([FRONT, 0, edge], [0, 0, low - edge], gate.height);
	edge = high;
}
quad("room", "wall", [FRONT, gate.height, LEFT], [0, 0, RIGHT - LEFT], [0, TOP - gate.height, 0]);
const FRAME = 0.1;
bays.forEach((z, i) => {
	const [low, high] = [z - gate.width / 2, z + gate.width / 2];
	box("room", "dark", [FRONT - 0.03, 0, low - FRAME], [FRONT + 0.3, gate.height, low]);
	box("room", "dark", [FRONT - 0.03, 0, high], [FRONT + 0.3, gate.height, high + FRAME]);
	box("room", "dark", [FRONT - 0.03, gate.height, low - FRAME], [FRONT + 0.3, gate.height + FRAME, high + FRAME]);
	quad(`gate_${i}`, "shutter", [FRONT + 0.15, 0.06, low], [0, 0, gate.width], [0, gate.height, 0]);
	box(`gate_${i}`, "dark", [FRONT + 0.12, 0, low], [FRONT + 0.2, 0.08, high]);
});
quad("outside", "outside", [OUTSIDE, -2, LEFT * 3], [0, 0, 3 * (RIGHT - LEFT)], [0, 14, 0]);

// vagas pintadas
for (const z of [bays[0] + 2.9, (bays[0] + bays[1]) / 2, (bays[1] + bays[2]) / 2, bays[2] - 2.9])
	quad("room", "paint", [-3.2, 0.004, z + 0.05], [6.8, 0, 0], [0, 0, -0.1]);
for (const z of bays) quad("room", "paint", [-3.3, 0.004, z + 2.95], [0.1, 0, 0], [0, 0, -5.9]);

// vigas no teto e, penduradas entre elas e ao longo dos carros, as lâmpadas
for (let x = BACK + 2.2; x < FRONT - 1; x += 3.3) solidBox("ceiling", [x, TOP - 0.3, LEFT], [x + 0.18, TOP, RIGHT]);
const lamps = [];
for (const z of bays)
	for (const side of [-tubes.aside, tubes.aside]) {
		const [low, high] = [
			[tubes.x[0], tubes.y, z + side - tubes.width / 2],
			[tubes.x[1], tubes.y + tubes.thickness, z + side + tubes.width / 2],
		];
		box("lamps", "lamp", low, high);
		lamps.push([low, high]);
	}

// móveis na parede do fundo, entre as vagas
const PROPS = [
	...[2.9, -2.9].map((z) => ({ item: "steel_frame_shelves_01", at: [BACK + 0.3, 0, z], turn: 1, scale: 0.1 })),
	{ item: "metal_tool_chest", at: [BACK + 0.35, 0, 4.25], turn: 1, scale: 1.25, keep: 0.3 },
	{ item: "metal_tool_chest", at: [BACK + 0.35, 0, -4.3], turn: 1, scale: 1.25, keep: 0.3 },
	...[0, 1, 2, 3].map((i) => ({
		item: "old_tyre",
		at: [BACK + 0.45, 0.085 + i * 0.172, 8.9],
		flat: i,
		scale: 1.05,
		keep: 0.4,
	})),
	...[0, 1, 2].map((i) => ({
		item: "old_tyre",
		at: [BACK + 0.45, 0.085 + i * 0.172, 8.1],
		flat: i + 5,
		scale: 1.05,
		keep: 0.4,
	})),
	...[0, 1, 2, 3].map((i) => ({
		item: "old_tyre",
		at: [BACK + 0.45, 0.085 + i * 0.172, -8.9],
		flat: i,
		scale: 1.05,
		keep: 0.4,
	})),
];
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder });
await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);
for (const { item, at, turn, flat, scale, keep = 1 } of PROPS) {
	const model = await io.read(path.join(source, item, `${item}_1k.gltf`));
	// giro de 90° de frente para a sala, ou deitado e virado um pouco a cada um
	const angle = flat === undefined ? 0 : flat * 1.3;
	const place = ([x, y, z]) =>
		turn
			? [z, y, -x]
			: [x * Math.cos(angle) - y * Math.sin(angle), z, -(x * Math.sin(angle) + y * Math.cos(angle))];
	const solid = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity], item];
	for (const node of model.getRoot().listNodes()) {
		const offset = node.getWorldTranslation();
		for (const primitive of node.getMesh()?.listPrimitives() ?? []) {
			const mesh = surfaceOf("room", item);
			const [position, normal, uv] = ["POSITION", "NORMAL", "TEXCOORD_0"].map((name) =>
				primitive.getAttribute(name),
			);
			const points = new Float32Array(position.getCount() * 3);
			for (let i = 0; i < position.getCount(); i++) {
				const point = add(at, place(add(position.getElement(i, []), offset)), scale);
				points.set(point, 3 * i);
				for (let c = 0; c < 3; c++) {
					solid[0][c] = Math.min(solid[0][c], point[c]);
					solid[1][c] = Math.max(solid[1][c], point[c]);
				}
			}
			let index = new Uint32Array(primitive.getIndices().getArray());
			if (keep < 1)
				[index] = MeshoptSimplifier.simplify(index, points, 3, 3 * Math.floor((index.length * keep) / 3), 0.01);
			// só os vértices que sobraram
			const kept = new Map();
			for (const i of index) {
				if (!kept.has(i)) {
					kept.set(i, mesh.position.length / 3);
					mesh.position.push(...points.subarray(3 * i, 3 * i + 3));
					mesh.normal.push(...place(normal.getElement(i, [])));
					mesh.uv.push(...uv.getElement(i, []));
					mesh.self.push(solids.length);
				}
				mesh.index.push(kept.get(i));
			}
		}
	}
	// a estante é vazada: quase não faz sombra
	if (item === "steel_frame_shelves_01") solid[0] = solid[1] = [1e3, 1e3, 1e3];
	solids.push(solid);
}

// ---------- luz ----------
const ROOM = [
	[BACK, 0, LEFT],
	[FRONT, TOP, RIGHT],
];
/** Ponto da sala que um raio atinge: distância, normal e material */
function trace(origin, direction, skip = -1) {
	let distance = Infinity;
	let axis = 0;
	for (let c = 0; c < 3; c++) {
		if (Math.abs(direction[c]) < 1e-9) continue;
		const t = (ROOM[direction[c] > 0 ? 1 : 0][c] - origin[c]) / direction[c];
		if (t < distance) [distance, axis] = [t, c];
	}
	const normal = [0, 0, 0];
	normal[axis] = -Math.sign(direction[axis]);
	const height = origin[1] + direction[1] * distance;
	let material = axis === 1 ? (direction[1] > 0 ? "ceiling" : "floor") : height < 1 ? "dark" : "wall";
	if (axis === 0 && direction[0] > 0 && height < gate.height) {
		const z = origin[2] + direction[2] * distance;
		if (openings.some(([low, high]) => z > low && z < high)) material = "shutter";
	}
	const hit = (low, high, name) => {
		let [near, far, side] = [1e-4, distance, -1];
		for (let c = 0; c < 3; c++) {
			const inverse = 1 / (Math.abs(direction[c]) < 1e-9 ? 1e-9 : direction[c]);
			let [a, b] = [(low[c] - origin[c]) * inverse, (high[c] - origin[c]) * inverse];
			if (a > b) [a, b] = [b, a];
			if (a > near) [near, side] = [a, c];
			far = Math.min(far, b);
		}
		if (near >= far || side < 0) return;
		[distance, material] = [near, name];
		normal.fill(0);
		normal[side] = -Math.sign(direction[side]);
	};
	solids.forEach(([low, high, name], i) => i !== skip && hit(low, high, name));
	for (const [low, high] of lamps) hit(low, high, "lamp");
	return { distance, normal, material };
}

function blocked(origin, direction, limit, skip) {
	return solids.some(([low, high], i) => {
		if (i === skip) return false;
		let [near, far] = [1e-4, limit];
		for (let c = 0; c < 3; c++) {
			const inverse = 1 / (Math.abs(direction[c]) < 1e-9 ? 1e-9 : direction[c]);
			const [a, b] = [(low[c] - origin[c]) * inverse, (high[c] - origin[c]) * inverse];
			near = Math.max(near, Math.min(a, b));
			far = Math.min(far, Math.max(a, b));
		}
		return near < far;
	});
}

/** Irradiância que chega das lâmpadas; para cima, elas emitem uma parte, que clareia o teto */
function direct(point, normal, count, skip) {
	let total = 0;
	for (const [low, high] of lamps) {
		const length = high[0] - low[0];
		const below = point[1] < low[1];
		// rente às lâmpadas, poucos pontos apareceriam um a um
		const samples = below ? count : 6 * count;
		const area = (length * (high[2] - low[2])) / samples;
		for (let i = 0; i < samples; i++) {
			const target = [low[0] + (length * (i + 0.5)) / samples, below ? low[1] : high[1], (low[2] + high[2]) / 2];
			const to = add(target, point, -1);
			const square = Math.max(0.02, dot(to, to));
			const distance = Math.sqrt(square);
			const direction = to.map((x) => x / distance);
			const facing = dot(direction, normal);
			if (facing <= 0) continue;
			// um pouco para os lados também: a lâmpada é uma caixa
			const emitted = Math.abs(direction[1]) * (below ? 1 : 0.35) + 0.12;
			if (skip !== null && blocked(point, direction, distance, skip)) continue;
			total += (lampRadiance * facing * emitted * area) / square;
		}
	}
	return total;
}

/** Direções bem espalhadas em volta da normal, com mais peso perto dela */
const spread = (count) =>
	Array.from({ length: count }, (_, i) => {
		const radius = Math.sqrt((i + 0.5) / count);
		const turn = i * Math.PI * (3 - Math.sqrt(5));
		return [radius * Math.cos(turn), radius * Math.sin(turn), Math.sqrt(1 - radius * radius)];
	});
const MANY = spread(96);
const FEW = spread(16);
/** Irradiância média dos rebatimentos seguintes, igual em toda a sala */
const AMBIENT = 1.4;

/** Lâmpadas, com sombra, e um rebatimento em cada superfície em volta */
function irradiance(point, normal, directions, skip = -1) {
	const tangent = unit(cross(normal, Math.abs(normal[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
	const bitangent = cross(normal, tangent);
	const start = add(point, normal, 0.01);
	let bounced = 0;
	for (const [a, b, c] of directions) {
		const direction = add(add(add([0, 0, 0], tangent, a), bitangent, b), normal, c);
		const { distance, normal: facing, material } = trace(start, direction, skip);
		const { albedo } = MATERIALS[material];
		if (albedo > 0) bounced += albedo * (AMBIENT + direct(add(start, direction, distance), facing, 4, null));
	}
	return direct(start, normal, 16, skip) + bounced / directions.length;
}

const started = process.hrtime.bigint();
for (const [node, meshes] of nodes) {
	for (const [material, mesh] of meshes) {
		const count = mesh.position.length / 3;
		mesh.light = new Uint16Array(4 * count);
		const known = new Map();
		for (let i = 0; i < count; i++) {
			const point = mesh.position.slice(3 * i, 3 * i + 3);
			const normal = unit(mesh.normal.slice(3 * i, 3 * i + 3));
			let light;
			// as lâmpadas não recebem luz
			if (MATERIALS[material].unlit) light = 0;
			else if (point[0] > FRONT + 0.25) light = daylightRadiance * 2;
			else {
				const key = [...point, ...normal].map((x) => x.toFixed(2)).join();
				const isProp = mesh.self[i] >= 0;
				// dentro da sala, mesmo nos cantos e no vão dos portões
				const inside = [0, 1, 2].map((c) => Math.min(ROOM[1][c] - 0.02, Math.max(ROOM[0][c] + 0.02, point[c])));
				light = known.get(key) ?? irradiance(inside, normal, isProp ? FEW : MANY, mesh.self[i]);
				known.set(key, light);
			}
			mesh.light.fill(Math.round(65535 * Math.min(1, light / maxLight)), 4 * i, 4 * i + 3);
			mesh.light[4 * i + 3] = 65535;
		}
	}
	console.log(node, [...meshes].map(([name, { index }]) => `${name} ${index.length / 3}`).join(", "));
}
console.log(`luz em ${Number((process.hrtime.bigint() - started) / 1000000n)} ms`);
for (const [x, y, z] of [
	[0, 0, 0],
	[0, 0, 2.9],
	[-8, 0, 0],
	[7, 0, 9],
])
	console.log(`piso em ${x},${z}:`, irradiance([x, y, z], [0, 1, 0], MANY).toFixed(2));

// ---------- a vista do meio da sala, para a pintura refletir ----------
const WIDTH = 1024;
const pixels = Buffer.alloc(((WIDTH * WIDTH) / 2) * 4);
const EYE = [0, 1, 0];
for (let y = 0; y < WIDTH / 2; y++) {
	for (let x = 0; x < WIDTH; x++) {
		const turn = ((x + 0.5) / WIDTH - 0.5) * 2 * Math.PI;
		const rise = (0.5 - (y + 0.5) / (WIDTH / 2)) * Math.PI;
		const direction = [Math.cos(rise) * Math.cos(turn), Math.sin(rise), Math.cos(rise) * Math.sin(turn)];
		const { distance, normal, material } = trace(EYE, direction);
		const { albedo, color } = MATERIALS[material];
		const light =
			material === "lamp"
				? lampRadiance
				: (albedo * (AMBIENT + direct(add(EYE, direction, distance), normal, 8, -1))) / Math.PI;
		const tint = color && albedo > 0 ? color.map((c) => c / Math.max(...color)) : [1, 1, 1];
		const rgb = tint.map((c) => c * light);
		// RGBE: uma potência de dois comum às três cores
		const exponent = Math.ceil(Math.log2(Math.max(...rgb, 1e-9)));
		pixels.set(
			[...rgb.map((c) => Math.min(255, Math.floor((c / 2 ** exponent) * 256))), exponent + 128],
			4 * (y * WIDTH + x),
		);
	}
}
mkdirSync(hdrFolder, { recursive: true });
const header = `#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${WIDTH / 2} +X ${WIDTH}\n`;
writeFileSync(path.join(hdrFolder, "garagem.hdr"), Buffer.concat([Buffer.from(header), pixels]));

// ---------- arquivo ----------
const document = new Document();
document.createExtension(EXTTextureWebP).setRequired(true);
document.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: "quantize" });
const buffer = document.createBuffer();
const scene = document.createScene("garagem");
const webp = async (name, file, size, quality, change = (image) => image) =>
	document
		.createTexture(name)
		.setMimeType("image/webp")
		.setImage(await change(sharp(file).resize(size, size)).webp({ quality, effort: 6 }).toBuffer());
const materials = {};
for (const [name, { item, size, texture = 1024, color, roughness = 1, metal, grade }] of Object.entries(MATERIALS)) {
	const material = (materials[name] = document.createMaterial(name));
	material.setRoughnessFactor(roughness).setMetallicFactor(metal ? 1 : 0);
	if (color) material.setBaseColorFactor([...color, 1]);
	if (!item) continue;
	const recolor = (image) => (grade ? image.modulate({ saturation: grade[0], brightness: grade[1] }) : image);
	// no piso, o reflexo das lâmpadas mostraria cada defeito de compressão: só a aspereza, em cinza, e sem relevo
	const polished = name === "floor";
	const surface = (image) => (polished ? image.extractChannel(1) : image);
	material
		.setBaseColorTexture(await webp(`${name}_color`, photo(item, `diff_${size}.jpg`), texture, 82, recolor))
		.setMetallicRoughnessTexture(
			await webp(
				`${name}_surface`,
				photo(item, `arm_${size}.jpg`),
				polished ? texture : texture / 2,
				polished ? 97 : 82,
				surface,
			),
		);
	if (polished) continue;
	material.setNormalTexture(await webp(`${name}_normal`, photo(item, `nor_gl_${size}.jpg`), texture, 88));
}
for (const [name, meshes] of nodes) {
	const mesh = document.createMesh(name);
	for (const [material, { position, normal, uv, index, light }] of meshes) {
		const accessor = (type, array) => document.createAccessor().setType(type).setArray(array).setBuffer(buffer);
		mesh.addPrimitive(
			document
				.createPrimitive()
				.setMaterial(materials[material])
				.setIndices(accessor("SCALAR", new Uint32Array(index)))
				.setAttribute("POSITION", accessor("VEC3", new Float32Array(position)))
				.setAttribute("NORMAL", accessor("VEC3", new Float32Array(normal)))
				.setAttribute("TEXCOORD_0", accessor("VEC2", new Float32Array(uv)))
				.setAttribute("COLOR_0", accessor("VEC4", light).setNormalized(true)),
		);
	}
	scene.addChild(document.createNode(name).setMesh(mesh));
}
await document.transform(
	prune({ keepAttributes: true, keepSolidTextures: true }),
	reorder({ encoder: MeshoptEncoder }),
	quantize({ pattern: /^(POSITION|NORMAL|TEXCOORD)(_\d+)?$/, quantizePosition: 14, quantizeTexcoord: 14 }),
);
const output = path.join(ROOT, "public/assets/garage/garage.glb");
mkdirSync(path.dirname(output), { recursive: true });
await io.write(output, document);
console.log(`garage.glb: ${Math.round(statSync(output).size / 1024)} KB`);
