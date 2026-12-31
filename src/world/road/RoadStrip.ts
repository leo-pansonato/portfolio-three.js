import { SURFACES, SurfaceMaterial } from "../../data/surfaces";
import { RoadLayout } from "./RoadLayout";

/** Distância entre linhas da grade ao longo do eixo (m); a real é ajustada para fechar a volta */
const ROW_STEP = 2;
/** Subdivisões de cada vão da B-spline para medir o comprimento */
const LENGTH_SAMPLES = 32;
/** Do asfalto para fora (m): crista da zebra e fim do acostamento */
const KERB_OFFSET = 1.2;
const SHOULDER_OFFSET = 2.5;
const KERB_HEIGHT = 0.05;
/** O talude desce 1 m a cada 2,5 m e termina abaixo da planície, para as duas malhas se cruzarem */
const EMBANKMENT_SLOPE = 2.5;
const EMBANKMENT_MIN_LENGTH = 4;
const TOE_HEIGHT = -0.05;
/** Meia-altura das ondulações do asfalto gasto (m) */
const WORN_AMPLITUDE = 0.008;
/** Transição de uma zona para o piso normal (m) */
const ZONE_FADE = 6;
/** Alturas são guardadas em múltiplos disto (m) */
const HEIGHT_QUANTUM = 1e-4;

/**
 * Grade de alturas de uma via fechada: linhas a cada ~2 m do eixo, perpendiculares a ele, com 17 colunas.
 * Fonte única da forma: a consulta das rodas (RoadSurface), o desenho e o colisor do chassi saem dela.
 */
export interface RoadStrip {
	readonly rows: number;
	readonly columns: number;
	/** Distância entre linhas (m) */
	readonly rowStep: number;
	/** Do eixo à borda do asfalto (m) */
	readonly halfWidth: number;
	/** Eixo e vetor unitário para a direita, por linha: x, z, direitaX, direitaZ */
	readonly axis: Float64Array;
	/** Distância ao eixo (m; positiva à direita), por linha e coluna, crescente */
	readonly offsets: Float64Array;
	/** Altura (m), por linha e coluna */
	readonly heights: Float64Array;
	/** Areia, zebra e desgaste (0–1), por linha e coluna */
	readonly zones: Float32Array;
	/** `SurfaceMaterial` (aderência, resistência ao rolamento, aspereza, soltura), por linha e coluna */
	readonly materials: Float64Array;
}

export const ZONE_CHANNELS = 3;
export const MATERIAL_CHANNELS = 4;

/** Valor de uma B-spline cúbica uniforme fechada no vão `i`, em `t` (0–1) */
function spline(points: RoadLayout["points"], component: number, i: number, t: number): number {
	const n = points.length;
	const s = 1 - t;
	return (
		(s * s * s * points[(i + n - 1) % n][component] +
			(3 * t * t * t - 6 * t * t + 4) * points[i % n][component] +
			(3 * s * s * s - 6 * s * s + 4) * points[(i + 1) % n][component] +
			t * t * t * points[(i + 2) % n][component]) /
		6
	);
}

/** Parâmetros da B-spline (vão + fração) igualmente espaçados em comprimento */
function evenParameters(points: RoadLayout["points"]): { parameters: number[]; step: number } {
	const total = points.length * LENGTH_SAMPLES;
	const lengths = [0];
	const at = (k: number, component: number) =>
		spline(points, component, Math.floor(k / LENGTH_SAMPLES), (k % LENGTH_SAMPLES) / LENGTH_SAMPLES);
	for (let k = 1; k <= total; k++) {
		const dx = at(k, 0) - at(k - 1, 0);
		const dz = at(k, 1) - at(k - 1, 1);
		lengths.push(lengths[k - 1] + Math.sqrt(dx * dx + dz * dz));
	}
	const rows = Math.round(lengths[total] / ROW_STEP);
	const step = lengths[total] / rows;
	const parameters: number[] = [];
	for (let row = 0, k = 1; row < rows; row++) {
		while (lengths[k] < row * step) k++;
		const fraction = (row * step - lengths[k - 1]) / (lengths[k] - lengths[k - 1]);
		parameters.push((k - 1 + fraction) / LENGTH_SAMPLES);
	}
	return { parameters, step };
}

/** Número repetível em [−1, 1] a partir de dois inteiros */
function noise(a: number, b: number): number {
	let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35);
	h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
	h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
	return ((h ^ (h >>> 15)) >>> 0) / 2147483647.5 - 1;
}

/** Peso de cada tipo de zona no ponto (0–1); as do mesmo tipo se somam, então duas que se encostam não deixam emenda */
function zoneWeights(zones: RoadLayout["zones"], s: number, offset: number) {
	const weights = { sand: 0, kerb: 0, worn: 0 };
	for (const { kind, side, from, to } of zones) {
		if ((side === "right" && offset <= 0) || (side === "left" && offset >= 0)) continue;
		const weight = Math.max(0, Math.min(1, (s - from) / ZONE_FADE + 0.5, (to - s) / ZONE_FADE + 0.5));
		weights[kind] = Math.min(1, weights[kind] + weight);
	}
	return weights;
}

export function buildRoadStrip(layout: RoadLayout): RoadStrip {
	const { points, halfWidth } = layout;
	const { parameters, step } = evenParameters(points);
	const rows = parameters.length;
	const kerb = halfWidth + KERB_OFFSET;
	const shoulder = halfWidth + SHOULDER_OFFSET;
	// metade direita; a esquerda é o espelho. As duas últimas (talude) dependem da altura
	const half = [0.25 * halfWidth, 0.5 * halfWidth, 0.75 * halfWidth, halfWidth, kerb, shoulder];
	const columns = 2 * (half.length + 2) + 1;
	const middle = half.length + 2;

	const axis = new Float64Array(rows * 4);
	const offsets = new Float64Array(rows * columns);
	const heights = new Float64Array(rows * columns);
	const zones = new Float32Array(rows * columns * ZONE_CHANNELS);
	const materials = new Float64Array(rows * columns * MATERIAL_CHANNELS);

	const position = (row: number, component: number) => {
		const parameter = parameters[(row + rows) % rows];
		const span = Math.floor(parameter);
		return spline(points, component, span, parameter - span);
	};

	for (let row = 0; row < rows; row++) {
		const tangentX = position(row + 1, 0) - position(row - 1, 0);
		const tangentZ = position(row + 1, 1) - position(row - 1, 1);
		const length = Math.sqrt(tangentX * tangentX + tangentZ * tangentZ);
		axis.set([position(row, 0), position(row, 1), -tangentZ / length, tangentX / length], row * 4);

		const height = position(row, 2);
		const bank = position(row, 3);
		const s = row * step;
		for (let column = 0; column < columns; column++) {
			const cell = row * columns + column;
			const side = Math.sign(column - middle);
			const ring = Math.abs(column - middle);
			const offset = ring === 0 ? 0 : side * half[Math.min(ring, half.length) - 1];
			let y = height - bank * offset;

			const weights = zoneWeights(layout.zones, s, offset);
			zones.set([weights.sand, weights.kerb, weights.worn], cell * ZONE_CHANNELS);
			// a zebra ocupa só a crista dela, e o desgaste, só o asfalto
			const kerbWeight = ring === 5 ? weights.kerb : 0;
			const wornWeight = ring <= 4 ? weights.worn : 0;
			y += wornWeight * WORN_AMPLITUDE * noise(row, column) + kerbWeight * KERB_HEIGHT;
			let { grip, rollingCoefficient, roughness, looseness }: SurfaceMaterial = SURFACES.asphalt;
			for (const [weight, surface] of [
				[wornWeight, SURFACES.wornAsphalt],
				[kerbWeight, SURFACES.kerb],
				[weights.sand, SURFACES.compactSand],
			] as const) {
				grip += weight * (surface.grip - grip);
				rollingCoefficient += weight * (surface.rollingCoefficient - rollingCoefficient);
				roughness += weight * (surface.roughness - roughness);
				looseness += weight * (surface.looseness - looseness);
			}
			materials.set([grip, rollingCoefficient, roughness, looseness], cell * MATERIAL_CHANNELS);

			if (ring > half.length) {
				const run = Math.max(EMBANKMENT_MIN_LENGTH, EMBANKMENT_SLOPE * (y - TOE_HEIGHT));
				const down = (ring - half.length) / 2;
				offsets[cell] = offset + side * run * down;
				y += (TOE_HEIGHT - y) * down;
			} else {
				offsets[cell] = offset;
			}
			heights[cell] = Math.round(y / HEIGHT_QUANTUM) * HEIGHT_QUANTUM;
		}
	}
	return { rows, columns, rowStep: step, halfWidth, axis, offsets, heights, zones, materials };
}
