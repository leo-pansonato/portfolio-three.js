/**
 * Compila um céu HDR equiretangular (.hdr, RGBE) em duas imagens pequenas decodificadas na GPU por `src/render/Sky`:
 *
 * - `<nome>_gain.webp`: ganho em log2, baixa resolução, sem perda (cinza de 8 bits entre `minStops` e `maxStops`);
 * - `<nome>_base.webp`: radiância dividida pelo ganho já quantizado e interpolado, em sRGB, na resolução cheia.
 *
 * radiância = base(linear) · 2^(minStops + ganho · (maxStops − minStops)); os limites vão em `<nome>.json`.
 *
 * Com `--puro`, para céus sem paisagem: sol no azimute da luz do jogo, brilho dele limitado (a luz
 * direcional já o representa) e, abaixo do horizonte, a cor dele escurecendo até a do chão. Com `--quente`, também
 * deixa alaranjado o que o sol ilumina (nuvens, horizonte e o clarão dele); o azul do céu fica como na foto.
 *
 * Uso: cd tools/assets && npm install && node build_sky.mjs <entrada.hdr> <pasta de saída> [--puro | --quente]
 */
import { Buffer } from "node:buffer";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { FloatType } from "three";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";

const GAIN_WIDTH = 1024;
const BASE_QUALITY = 90;
/** Menor radiância que recebe ganho próprio; abaixo dela a base só escurece */
const FLOOR = 2 ** -8;

/** Azimute do sol nas estradas (`BEHIND` em src/data/biomes/skies.ts), em voltas da imagem */
const SUN_TURN = 0.5 + Math.atan2(0.819, -0.574) / (2 * Math.PI);
/** Radiância máxima do sol num céu puro */
const SUN_PEAK = 60;
/** Cor que multiplica o que é branco ou dourado num céu quente */
const WARM = [1.18, 0.98, 0.72];

const [input, outputDir, option] = process.argv.slice(2);
if (!input || !outputDir) throw new Error("Uso: node build_sky.mjs <entrada.hdr> <pasta de saída> [--puro | --quente]");
const name = path.basename(input, ".hdr");
const file = readFileSync(input);
const loader = new HDRLoader().setDataType(FloatType);
const parsed = loader.parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
const { width, height, data } = option ? preparePureSky(parsed, option === "--quente") : parsed;
const ratio = width / GAIN_WIDTH;
const gainHeight = height / ratio;
const wrap = (x) => (x + GAIN_WIDTH) % GAIN_WIDTH;
const clampY = (y) => Math.min(gainHeight - 1, Math.max(0, y));

// maior canal em cada bloco, com um vizinho de folga: a base interpolada não passa de 1
const block = new Float32Array(GAIN_WIDTH * gainHeight).fill(FLOOR);
for (let y = 0; y < height; y++) {
	for (let x = 0; x < width; x++) {
		const i = (y * width + x) * 4;
		const b = Math.floor(y / ratio) * GAIN_WIDTH + Math.floor(x / ratio);
		block[b] = Math.max(block[b], data[i], data[i + 1], data[i + 2]);
	}
}
const stops = new Float32Array(block.length);
let minStops = Infinity;
let maxStops = -Infinity;
for (let y = 0; y < gainHeight; y++) {
	for (let x = 0; x < GAIN_WIDTH; x++) {
		let peak = 0;
		for (let dy = -1; dy <= 1; dy++) {
			for (let dx = -1; dx <= 1; dx++) peak = Math.max(peak, block[clampY(y + dy) * GAIN_WIDTH + wrap(x + dx)]);
		}
		const value = Math.log2(peak);
		stops[y * GAIN_WIDTH + x] = value;
		minStops = Math.min(minStops, value);
		maxStops = Math.max(maxStops, value);
	}
}
const gain = new Uint8Array(stops.length);
// o maior valor pode passar de 255 por arredondamento, e viraria 0
for (let i = 0; i < gain.length; i++)
	gain[i] = Math.min(255, Math.ceil(((stops[i] - minStops) / (maxStops - minStops)) * 255));

/** Mesma interpolação bilinear da GPU (centros de texel, repetição só na horizontal) */
function gainAt(u, v) {
	const x = u * GAIN_WIDTH - 0.5;
	const y = v * gainHeight - 0.5;
	const [x0, y0] = [Math.floor(x), Math.floor(y)];
	const [fx, fy] = [x - x0, y - y0];
	const at = (ix, iy) => gain[clampY(iy) * GAIN_WIDTH + wrap(ix)] / 255;
	const top = at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx;
	const bottom = at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx;
	return 2 ** (minStops + (top * (1 - fy) + bottom * fy) * (maxStops - minStops));
}

function preparePureSky({ width: w, height: h, data: source }, warm) {
	let sun = 0;
	for (let i = 0; i < w * h; i++) if (source[i * 4 + 1] > source[sun * 4 + 1]) sun = i;
	const turn = (sun % w) - Math.round(SUN_TURN * w);
	const result = new Float32Array(source.length);
	const horizonRow = h / 2 - 4;
	for (let y = 0; y < h; y++) {
		// de 4° a 50° abaixo do horizonte, a cor dele cai até a de um chão
		const below = Math.max(0, Math.min(1, (((y + 0.5) / h - 0.5) * 180 - 4) / 46));
		const shade = 1 - 0.8 * below;
		for (let x = 0; x < w; x++) {
			const at = (Math.min(y, horizonRow) * w + ((x + turn + w) % w)) * 4;
			const peak = Math.max(source[at], source[at + 1], source[at + 2]);
			const scale = (y > horizonRow ? shade : 1) * Math.min(1, SUN_PEAK / peak);
			// 0 no azul do céu, 1 no que é branco ou dourado
			const lit = warm ? Math.max(0, Math.min(1, (source[at] / source[at + 2] - 0.5) / 0.5)) : 0;
			for (let c = 0; c < 3; c++)
				result[(y * w + x) * 4 + c] = source[at + c] * scale * (1 + lit * (WARM[c] - 1));
		}
	}
	return { width: w, height: h, data: result };
}

const toSrgb = (x) => (x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055);
const base = Buffer.alloc(width * height * 3);
for (let y = 0; y < height; y++) {
	for (let x = 0; x < width; x++) {
		const i = y * width + x;
		const g = gainAt((x + 0.5) / width, (y + 0.5) / height);
		for (let c = 0; c < 3; c++) base[i * 3 + c] = Math.round(toSrgb(Math.min(1, data[i * 4 + c] / g)) * 255);
	}
}

mkdirSync(outputDir, { recursive: true });
const output = (suffix) => path.join(outputDir, `${name}${suffix}`);
await sharp(base, { raw: { width, height, channels: 3 } })
	.webp({ quality: BASE_QUALITY, effort: 6, smartSubsample: true })
	.toFile(output("_base.webp"));
await sharp(gain, { raw: { width: GAIN_WIDTH, height: gainHeight, channels: 1 } })
	.webp({ lossless: true, effort: 6 })
	.toFile(output("_gain.webp"));
writeFileSync(output(".json"), `${JSON.stringify({ minStops, maxStops })}\n`);

const decoded = await sharp(output("_base.webp")).removeAlpha().raw().toBuffer();
const toLinear = (x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
let error = 0;
let samples = 0;
const mean = { hdr: [0, 0, 0], decoded: [0, 0, 0] };
for (let y = 0; y < height; y += 3) {
	const weight = Math.sin(((y + 0.5) / height) * Math.PI);
	for (let x = 0; x < width; x += 3) {
		const i = y * width + x;
		const g = gainAt((x + 0.5) / width, (y + 0.5) / height);
		for (let c = 0; c < 3; c++) {
			const reference = data[i * 4 + c];
			const value = toLinear(decoded[i * 3 + c] / 255) * g;
			error += Math.abs(Math.log2((value + 0.01) / (reference + 0.01)));
			mean.hdr[c] += reference * weight;
			mean.decoded[c] += value * weight;
		}
		samples += 3;
	}
}
const size = ["_base.webp", "_gain.webp"].reduce((total, suffix) => total + statSync(output(suffix)).size, 0);
console.log(
	`${name}: ${width}×${height}, ${(file.length / 1e6).toFixed(1)} -> ${(size / 1e6).toFixed(2)} MB; ` +
		`${minStops.toFixed(2)} a ${maxStops.toFixed(2)} stops; erro médio ${(error / samples).toFixed(3)} stop; ` +
		`energia ${mean.decoded.map((v, c) => (v / mean.hdr[c]).toFixed(4)).join(" ")}`,
);
