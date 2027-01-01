/* global window, btoa */
/**
 * Roda no navegador, aberta por `build_nature.mjs`: transforma uma planta de milhões de triângulos em poucas dezenas de
 * quadros com fotos dela mesma. Devolve geometria (arrays) e imagens (RGBA, base64).
 */
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptSimplifier } from "meshoptimizer/simplifier";

/** Amostras por pixel em cada eixo: a borda das folhas sai suave */
const SUPERSAMPLE = 3;
/** Quanto o miolo da copa escurece (1 = nada) */
const CORE_SHADE = 0.45;

const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false });
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 100);

/** Cor crua da textura, sem luz: os valores sRGB passam direto */
/** @param darkness abaixo deste brilho a textura é fundo, não folha: para fotos que vieram sem transparência */
function createBakeMaterial(source, alphaMap, darkness = 0) {
	const raw = (texture) => {
		if (!texture) return null;
		const copy = texture.clone();
		copy.colorSpace = THREE.NoColorSpace;
		copy.needsUpdate = true;
		return copy;
	};
	return new THREE.ShaderMaterial({
		side: THREE.DoubleSide,
		uniforms: {
			colorMap: { value: raw(source.map) },
			alphaMap: { value: alphaMap },
			center: { value: new THREE.Vector3() },
			radius: { value: new THREE.Vector3(1, 1, 1) },
			shade: { value: 1 },
			darkness: { value: darkness },
			cutoff: { value: source.transparent || source.alphaTest > 0 ? 0.4 : -1 },
		},
		defines: alphaMap ? { HAS_ALPHA_MAP: "" } : {},
		vertexShader: /* glsl */ `
			varying vec2 vUv;
			varying vec3 vPosition;
			void main() {
				vUv = uv;
				vPosition = position;
				gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
			}
		`,
		fragmentShader: /* glsl */ `
			uniform sampler2D colorMap;
			uniform sampler2D alphaMap;
			uniform vec3 center;
			uniform vec3 radius;
			uniform float shade;
			uniform float cutoff;
			uniform float darkness;
			varying vec2 vUv;
			varying vec3 vPosition;
			void main() {
				vec4 color = texture2D(colorMap, vUv);
				#ifdef HAS_ALPHA_MAP
					color.a = texture2D(alphaMap, vUv).g;
				#endif
				if (color.a < cutoff || max(color.r, max(color.g, color.b)) < darkness) discard;
				float depth = clamp(length((vPosition - center) / radius), 0.0, 1.0);
				gl_FragColor = vec4(color.rgb * mix(shade, 1.0, depth * depth), 1.0);
			}
		`,
	});
}

/** Junta as partes de um nó por material, na posição do nó: sem índice, em coordenadas do modelo */
function readParts(node, alphaMaps, darkness) {
	const parts = [];
	node.traverse((mesh) => {
		if (!mesh.isMesh) return;
		const geometry = mesh.geometry;
		const index = geometry.index ? new Uint32Array(geometry.index.array) : null;
		const scale = mesh.getWorldScale(new THREE.Vector3());
		const positions = new Float32Array(geometry.attributes.position.count * 3);
		const point = new THREE.Vector3();
		for (let i = 0; i < geometry.attributes.position.count; i++)
			point
				.fromBufferAttribute(geometry.attributes.position, i)
				.multiply(scale)
				.toArray(positions, i * 3);
		const uv = geometry.attributes.uv;
		const uvs = new Float32Array(uv.count * 2);
		for (let i = 0; i < uv.count; i++) uvs.set([uv.getX(i), uv.getY(i)], i * 2);
		const { normal } = geometry.attributes;
		const normals = new Float32Array(normal.count * 3);
		for (let i = 0; i < normal.count; i++) normals.set([normal.getX(i), normal.getY(i), normal.getZ(i)], i * 3);
		const { material } = mesh;
		const alpha = Object.entries(alphaMaps).find(([name]) => material.name.includes(name));
		const leafy = material.transparent || material.alphaTest > 0;
		parts.push({
			name: material.name,
			leafy,
			positions,
			normals,
			uvs,
			index: index ?? Uint32Array.from({ length: positions.length / 3 }, (_, i) => i),
			material: createBakeMaterial(material, alpha?.[1] ?? null, leafy ? darkness : 0),
		});
	});
	return parts;
}

function boundsOf(parts) {
	const box = new THREE.Box3();
	const point = new THREE.Vector3();
	for (const { positions, index } of parts)
		for (const vertex of index) box.expandByPoint(point.fromArray(positions, vertex * 3));
	return box;
}

/** Lê o quadro desenhado já reduzido, com a cor das folhas espalhada para fora delas (as bordas não escurecem) */
function readTile(width, height) {
	const [w, h] = [width * SUPERSAMPLE, height * SUPERSAMPLE];
	const gl = renderer.getContext();
	const pixels = new Uint8Array(w * h * 4);
	gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
	const out = new Uint8ClampedArray(width * height * 4);
	const sums = new Float32Array(width * height * 4);
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const from = (y * w + x) * 4;
			if (pixels[from + 3] === 0) continue;
			// a leitura vem de baixo para cima
			const to = ((height - 1 - Math.floor(y / SUPERSAMPLE)) * width + Math.floor(x / SUPERSAMPLE)) * 4;
			for (let c = 0; c < 3; c++) sums[to + c] += pixels[from + c];
			sums[to + 3]++;
		}
	}
	let filled = new Uint8Array(width * height);
	for (let i = 0; i < filled.length; i++) {
		const count = sums[i * 4 + 3];
		if (count === 0) continue;
		filled[i] = 1;
		for (let c = 0; c < 3; c++) out[i * 4 + c] = sums[i * 4 + c] / count;
		out[i * 4 + 3] = (255 * count) / SUPERSAMPLE ** 2;
	}
	for (let pass = 0; pass < 24; pass++) {
		const next = filled.slice();
		for (let i = 0; i < filled.length; i++) {
			if (filled[i]) continue;
			const [x, y] = [i % width, Math.floor(i / width)];
			let count = 0;
			const sum = [0, 0, 0];
			for (const [dx, dy] of [
				[1, 0],
				[-1, 0],
				[0, 1],
				[0, -1],
			]) {
				const [nx, ny] = [x + dx, y + dy];
				if (nx < 0 || ny < 0 || nx >= width || ny >= height || !filled[ny * width + nx]) continue;
				count++;
				for (let c = 0; c < 3; c++) sum[c] += out[(ny * width + nx) * 4 + c];
			}
			if (count === 0) continue;
			next[i] = 1;
			for (let c = 0; c < 3; c++) out[i * 4 + c] = sum[c] / count;
		}
		filled = next;
	}
	return out;
}

/**
 * Fotografa partes numa direção, sem perspectiva
 * @param right eixo horizontal da foto
 * @param up eixo vertical da foto
 * @param area {x, y, halfWidth, halfHeight} no plano da foto, a partir da origem do modelo
 */
function photograph(meshes, right, up, area, width, height) {
	const forward = new THREE.Vector3().crossVectors(right, up);
	camera.left = area.x - area.halfWidth;
	camera.right = area.x + area.halfWidth;
	camera.top = area.y + area.halfHeight;
	camera.bottom = area.y - area.halfHeight;
	camera.updateProjectionMatrix();
	camera.matrixAutoUpdate = false;
	camera.matrix.makeBasis(right, up, forward).setPosition(forward.clone().multiplyScalar(50));
	camera.matrixWorldNeedsUpdate = true;
	renderer.setPixelRatio(1);
	renderer.setSize(width * SUPERSAMPLE, height * SUPERSAMPLE, false);
	renderer.setClearColor(0, 0);
	const scene = new THREE.Scene();
	for (const mesh of meshes) scene.add(mesh);
	renderer.render(scene, camera);
	return readTile(width, height);
}

function createMesh(part, index = part.index) {
	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute("position", new THREE.BufferAttribute(part.positions, 3));
	geometry.setAttribute("uv", new THREE.BufferAttribute(part.uvs, 2));
	geometry.setIndex(new THREE.BufferAttribute(index, 1));
	const mesh = new THREE.Mesh(geometry, part.material);
	mesh.frustumCulled = false;
	return mesh;
}

/** Folha de quadros: cada foto ocupa um, da esquerda para a direita e de cima para baixo */
class Atlas {
	constructor(columns, rows, tileWidth, tileHeight) {
		Object.assign(this, { columns, rows, tileWidth, tileHeight, used: 0 });
		this.width = columns * tileWidth;
		this.height = rows * tileHeight;
		this.pixels = new Uint8ClampedArray(this.width * this.height * 4);
	}

	/** @returns u0, v0, u1, v1 do quadro (v para baixo, como no glTF) */
	add(tile) {
		const column = this.used % this.columns;
		const row = Math.floor(this.used++ / this.columns);
		if (row >= this.rows) throw new Error("atlas cheio");
		for (let y = 0; y < this.tileHeight; y++) {
			const from = y * this.tileWidth * 4;
			const to = ((row * this.tileHeight + y) * this.width + column * this.tileWidth) * 4;
			this.pixels.set(tile.subarray(from, from + this.tileWidth * 4), to);
		}
		return [column / this.columns, row / this.rows, (column + 1) / this.columns, (row + 1) / this.rows];
	}

	async encode() {
		let binary = "";
		for (let i = 0; i < this.pixels.length; i += 32768)
			binary += String.fromCharCode(...this.pixels.subarray(i, i + 32768));
		return { width: this.width, height: this.height, data: btoa(binary) };
	}
}

/** Acumula quadros e triângulos em arrays */
class MeshData {
	positions = [];
	normals = [];
	uvs = [];
	indices = [];

	/** Retângulo com centro, metades e uma normal por canto */
	quad(center, halfRight, halfUp, [u0, v0, u1, v1], normalAt) {
		const first = this.positions.length / 3;
		for (const [x, y, u, v] of [
			[-1, -1, u0, v1],
			[1, -1, u1, v1],
			[1, 1, u1, v0],
			[-1, 1, u0, v0],
		]) {
			const corner = center.clone().addScaledVector(halfRight, x).addScaledVector(halfUp, y);
			this.positions.push(...corner.toArray());
			this.normals.push(...normalAt(corner).toArray());
			this.uvs.push(u, v);
		}
		this.indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
	}
}

const UP = new THREE.Vector3(0, 1, 0);
const directionOf = (turn) => new THREE.Vector3(Math.cos(turn), 0, Math.sin(turn));

/** Normal de uma copa: para fora do eixo, e mais para cima no alto */
function crownNormal(box) {
	const center = box.getCenter(new THREE.Vector3());
	const half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
	return (point) =>
		new THREE.Vector3(
			(point.x - center.x) / half.x,
			0.9 + (point.y - center.y) / half.y,
			(point.z - center.z) / half.z,
		).normalize();
}

/** Vista de longe: `views` fotos em volta do eixo, num quadro que o jogo gira para a câmera */
function bakeImpostor(parts, atlas, views) {
	const box = boundsOf(parts);
	// o mesmo enquadramento em todas as vistas, centrado no eixo de giro
	let radius = 0;
	for (const { positions, index } of parts)
		for (const vertex of index)
			radius = Math.max(radius, Math.hypot(positions[vertex * 3], positions[vertex * 3 + 2]));
	const bottom = Math.max(0, box.min.y);
	const halfHeight = (box.max.y - bottom) / 2;
	const area = { x: 0, y: bottom + halfHeight, halfWidth: radius, halfHeight };
	const meshes = parts.map((part) => createMesh(part));
	const first = atlas.used;
	for (let view = 0; view < views; view++) {
		const toCamera = directionOf((view / views) * 2 * Math.PI);
		const right = new THREE.Vector3().crossVectors(UP, toCamera);
		atlas.add(photograph(meshes, right, UP, area, atlas.tileWidth, atlas.tileHeight));
	}
	return { first, views, columns: atlas.columns, rows: atlas.rows, radius, bottom, height: 2 * halfHeight };
}

/** Agrupa os triângulos das folhas em `count` maços próximos */
function clusterTriangles(parts, count) {
	const centers = [];
	const triangles = [];
	parts.forEach((part, partIndex) => {
		for (let t = 0; t < part.index.length; t += 3) {
			const point = [0, 1, 2].map((c) => {
				let sum = 0;
				for (let k = 0; k < 3; k++) sum += part.positions[part.index[t + k] * 3 + c];
				return sum / 3;
			});
			triangles.push([partIndex, t, ...point]);
		}
	});
	for (let i = 0; i < count; i++)
		centers.push(triangles[Math.floor(((i + 0.5) / count) * triangles.length)].slice(2));
	const step = Math.max(1, Math.floor(triangles.length / 12000));
	const nearest = ([, , x, y, z]) => {
		let best = 0;
		let bestDistance = Infinity;
		for (let i = 0; i < count; i++) {
			const [cx, cy, cz] = centers[i];
			const distance = (x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2;
			if (distance < bestDistance) [best, bestDistance] = [i, distance];
		}
		return best;
	};
	for (let round = 0; round < 12; round++) {
		const sums = centers.map(() => [0, 0, 0, 0]);
		for (let i = 0; i < triangles.length; i += step) {
			const sum = sums[nearest(triangles[i])];
			for (let c = 0; c < 3; c++) sum[c] += triangles[i][2 + c];
			sum[3]++;
		}
		sums.forEach((sum, i) => sum[3] > 0 && (centers[i] = sum.slice(0, 3).map((value) => value / sum[3])));
	}
	const clusters = centers.map((center) => ({ center: new THREE.Vector3(...center), lists: parts.map(() => []) }));
	for (const triangle of triangles) {
		const [partIndex, t] = triangle;
		const { index } = parts[partIndex];
		clusters[nearest(triangle)].lists[partIndex].push(index[t], index[t + 1], index[t + 2]);
	}
	return clusters.filter(({ lists }) => lists.some((list) => list.length > 0));
}

/** Vista de perto de uma copa: cada maço vira dois quadros cruzados com a foto dele */
function bakeCrown(parts, atlas, count) {
	const box = boundsOf(parts);
	const normalAt = crownNormal(box);
	const mesh = new MeshData();
	for (const { center, lists } of clusterTriangles(parts, count)) {
		const pieces = parts.map((part, i) => ({ ...part, index: Uint32Array.from(lists[i]) }));
		const meshes = pieces.map((piece) => createMesh(piece));
		const out = new THREE.Vector3(center.x, 0, center.z);
		const facing = out.length() > 0.05 ? out.normalize() : directionOf(center.y * 7);
		for (const toCamera of [facing, new THREE.Vector3().crossVectors(UP, facing)]) {
			const right = new THREE.Vector3().crossVectors(UP, toCamera);
			const range = [Infinity, -Infinity, Infinity, -Infinity];
			const point = new THREE.Vector3();
			for (const { positions, index } of pieces) {
				for (const vertex of index) {
					point.fromArray(positions, vertex * 3);
					const x = point.dot(right);
					range[0] = Math.min(range[0], x);
					range[1] = Math.max(range[1], x);
					range[2] = Math.min(range[2], point.y);
					range[3] = Math.max(range[3], point.y);
				}
			}
			const area = {
				x: (range[0] + range[1]) / 2,
				y: (range[2] + range[3]) / 2,
				halfWidth: (range[1] - range[0]) / 2,
				halfHeight: (range[3] - range[2]) / 2,
			};
			const uv = atlas.add(photograph(meshes, right, UP, area, atlas.tileWidth, atlas.tileHeight));
			const middle = right
				.clone()
				.multiplyScalar(area.x)
				.addScaledVector(toCamera, center.dot(toCamera))
				.addScaledVector(UP, area.y);
			mesh.quad(
				middle,
				right.clone().multiplyScalar(area.halfWidth),
				UP.clone().multiplyScalar(area.halfHeight),
				uv,
				normalAt,
			);
		}
	}
	return mesh;
}

/** Planta baixa: três quadros cruzados com a foto de cada lado */
function bakeTuft(parts, atlas) {
	const box = boundsOf(parts);
	const center = box.getCenter(new THREE.Vector3());
	const half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
	const halfWidth = Math.max(half.x, half.z);
	const meshes = parts.map((part) => createMesh(part));
	const mesh = new MeshData();
	for (let side = 0; side < 3; side++) {
		const toCamera = directionOf((side / 3) * Math.PI);
		const right = new THREE.Vector3().crossVectors(UP, toCamera);
		const area = { x: center.dot(right), y: center.y, halfWidth, halfHeight: half.y };
		const uv = atlas.add(photograph(meshes, right, UP, area, atlas.tileWidth, atlas.tileHeight));
		// a normal aponta quase para cima: a planta recebe a luz do chão em volta dela
		mesh.quad(
			new THREE.Vector3(0, center.y, 0),
			right.clone().multiplyScalar(halfWidth),
			new THREE.Vector3(0, half.y, 0),
			uv,
			(point) => new THREE.Vector3(0.35 * (point.x / halfWidth), 1, 0.35 * (point.z / halfWidth)).normalize(),
		);
	}
	return mesh;
}

/** Simplifica uma parte sólida até cerca de `triangles` */
function simplify(part, triangles) {
	const [loose] = [part.index];
	// vértices iguais na posição e na textura viram um só: a simplificação precisa da superfície ligada
	const seen = new Map();
	const remap = new Uint32Array(part.positions.length / 3);
	for (let i = 0; i < remap.length; i++) {
		const key = [...part.positions.subarray(i * 3, i * 3 + 3), ...part.uvs.subarray(i * 2, i * 2 + 2)]
			.map((value) => value.toFixed(5))
			.join();
		if (!seen.has(key)) seen.set(key, i);
		remap[i] = seen.get(key);
	}
	const welded = loose.map((vertex) => remap[vertex]);
	const target = Math.min(welded.length, triangles * 3);
	const attempt = (flags) =>
		MeshoptSimplifier.simplifyWithAttributes(
			welded,
			part.positions,
			3,
			part.uvs,
			2,
			[0.4, 0.4],
			null,
			target,
			1,
			flags,
		)[0];
	let index = attempt(["Prune"]);
	// peças soltas ou emendas de textura seguram a redução: libera as emendas e, em último caso, só a forma geral importa
	if (index.length > target * 1.4 || index.length < target * 0.4) index = attempt(["Permissive"]);
	if (index.length > target * 2 || index.length < target * 0.4)
		[index] = MeshoptSimplifier.simplifySloppy(welded, part.positions, 3, null, target, 1);
	const mesh = new MeshData();
	const used = new Map();
	for (const vertex of index) {
		if (!used.has(vertex)) {
			used.set(vertex, mesh.positions.length / 3);
			mesh.positions.push(...part.positions.subarray(vertex * 3, vertex * 3 + 3));
			mesh.normals.push(...part.normals.subarray(vertex * 3, vertex * 3 + 3));
			mesh.uvs.push(...part.uvs.subarray(vertex * 2, vertex * 2 + 2));
		}
		mesh.indices.push(used.get(vertex));
	}
	return mesh;
}

const plain = (mesh) => ({ ...mesh });

/** Escurece o miolo da copa nas fotos */
function shadeCrown(parts, box, shade) {
	const half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
	for (const { material } of parts) {
		material.uniforms.center.value.copy(box.getCenter(new THREE.Vector3()));
		material.uniforms.radius.value.copy(half);
		material.uniforms.shade.value = shade;
	}
}

/** @param recipe uma entrada de `nature.json`, com `url` e `alphaMaps` (nome do material → url) */
window.bake = async (recipe) => {
	await MeshoptSimplifier.ready;
	const textures = new THREE.TextureLoader();
	const alphaMaps = {};
	for (const [name, url] of Object.entries(recipe.alphaMaps ?? {})) {
		const texture = await textures.loadAsync(url);
		texture.flipY = false;
		texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
		alphaMaps[name] = texture;
	}
	const { scene } = await new GLTFLoader().loadAsync(recipe.url);
	scene.updateMatrixWorld(true);
	const nodes = scene.children.filter(
		(node) => !recipe.nodes || recipe.nodes.some((name) => node.name.endsWith(name)),
	);
	const variants = [];
	const { kind, tile } = recipe;
	const tiles = (count, [width, height], columns) =>
		new Atlas(Math.min(columns, count), Math.ceil(count / columns), width, height);
	const near = kind === "tree" ? tiles(nodes.length * recipe.clusters * 2, tile, 16) : null;
	const tufts = kind === "tuft" ? tiles(nodes.length * 3, tile, nodes.length > 2 ? 4 : 3) : null;
	const far = recipe.farTile ? tiles(nodes.length * 8, recipe.farTile, 8) : null;
	for (const node of nodes) {
		const parts = readParts(node, alphaMaps, recipe.darkness);
		const box = boundsOf(parts);
		const size = box.getSize(new THREE.Vector3()).toArray();
		const variant = { name: node.name, size, solids: [], cards: null, impostor: null };
		if (kind === "tuft") {
			shadeCrown(parts, box, 0.75);
			variant.cards = plain(bakeTuft(parts, tufts));
		} else {
			const leafy = parts.filter((part) => part.leafy);
			if (leafy.length > 0) {
				shadeCrown(leafy, boundsOf(leafy), CORE_SHADE);
				variant.cards = plain(bakeCrown(leafy, near, recipe.clusters));
			}
			const solid = parts.filter(
				(part) => !part.leafy && !(recipe.skip ?? []).some((name) => part.name.endsWith(name)),
			);
			for (const part of solid) {
				const levels = recipe.triangles.map((count) => plain(simplify(part, Math.round(count / solid.length))));
				variant.solids.push({ material: part.name, levels });
			}
		}
		if (far) variant.impostor = bakeImpostor(parts, far, 8);
		variants.push(variant);
	}
	const cards = near ?? tufts;
	return { variants, cards: cards && (await cards.encode()), far: far && (await far.encode()) };
};
window.ready = true;
