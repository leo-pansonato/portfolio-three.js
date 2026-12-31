import { beforeAll, describe, expect, it } from "vitest";
import { copyMaterial, MutableMaterial, SURFACES } from "../../src/data/surfaces";
import { testTrack } from "../../src/data/world/testTrack";
import FlatSurface from "../../src/world/FlatSurface";
import RoadSurface from "../../src/world/road/RoadSurface";
import { buildRoadStrip, RoadStrip } from "../../src/world/road/RoadStrip";
import { createSurfaceSample } from "../../src/world/SurfaceProbe";

let strip: RoadStrip;
let surface: RoadSurface;
const sample = createSurfaceSample();

beforeAll(() => {
	strip = buildRoadStrip(testTrack);
	surface = new RoadSurface(strip, new FlatSurface(1000));
});

/** Ponto do mundo a `s` m do começo e `d` m do eixo */
function at(s: number, d: number): [number, number] {
	const { axis, rows, rowStep } = strip;
	const along = ((s / rowStep) % rows) + rows;
	const row = Math.floor(along) % rows;
	const u = along % 1;
	const mix = (i: number) => axis[row * 4 + i] + u * (axis[((row + 1) % rows) * 4 + i] - axis[row * 4 + i]);
	return [mix(0) + d * mix(2), mix(1) + d * mix(3)];
}

function height(s: number, d: number): number {
	expect(surface.sample(...at(s, d), 100, sample)).toBe(true);
	return sample.height;
}

const length = () => strip.rows * strip.rowStep;

describe("grade da pista de prova", () => {
	it("fecha a volta de ~1,6 km com linhas igualmente espaçadas", () => {
		expect(length()).toBeGreaterThan(1550);
		expect(length()).toBeLessThan(1650);
		for (let row = 0; row < strip.rows; row++) {
			const next = (row + 1) % strip.rows;
			const step = Math.hypot(
				strip.axis[next * 4] - strip.axis[row * 4],
				strip.axis[next * 4 + 1] - strip.axis[row * 4 + 1],
			);
			expect(Math.abs(step - strip.rowStep)).toBeLessThan(0.005);
		}
	});

	it("tem rampas de 12%, a curva inclinada 6% e as curvas de raio 30 e 60 m", () => {
		let steepest = 0;
		let tightest = Infinity;
		for (let s = 0; s < length(); s += 2) {
			steepest = Math.max(steepest, Math.abs(height(s + 1, 0) - height(s - 1, 0)) / 2);
			const [a, b, c] = [at(s - 4, 0), at(s, 0), at(s + 4, 0)];
			const turn = Math.abs(Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]));
			tightest = Math.min(tightest, 4 / Math.min(turn, 2 * Math.PI - turn));
		}
		expect(steepest).toBeGreaterThan(0.115);
		expect(steepest).toBeLessThan(0.13);
		expect(tightest).toBeGreaterThan(26);
		expect(tightest).toBeLessThan(31);
		const middle = 608 + 94;
		expect((height(middle, -4) - height(middle, 4)) / 8).toBeCloseTo(0.06, 3);
	});
});

describe("consulta do piso da pista", () => {
	it("passa pelos pontos da grade", () => {
		for (let row = 0; row < strip.rows; row += 7) {
			for (let column = 1; column < strip.columns - 1; column++) {
				const cell = row * strip.columns + column;
				if (strip.heights[cell] < 0.01) continue;
				expect(height(row * strip.rowStep, strip.offsets[cell])).toBeCloseTo(strip.heights[cell], 9);
			}
		}
	});

	it("a normal é a inclinação da altura, em toda a volta e no talude", () => {
		const step = 1e-4;
		const other = createSurfaceSample();
		let checked = 0;
		for (let s = 0.37; s < length(); s += 5.3) {
			for (const d of [-8.3, -6.4, -3, 0.4, 4.4, 5.7, 8.4]) {
				const [x, z] = at(s, d);
				surface.sample(x, z, 100, sample);
				if (sample.height < 0.01) continue;
				const { x: nx, y: ny, z: nz } = sample.normal;
				const h = sample.height;
				surface.sample(x + step, z, 100, other);
				const slopeX = (other.height - h) / step;
				surface.sample(x, z + step, 100, other);
				expect(Math.abs(-nx / ny - slopeX)).toBeLessThan(2e-3);
				expect(Math.abs(-nz / ny - (other.height - h) / step)).toBeLessThan(2e-3);
				checked++;
			}
		}
		expect(checked).toBeGreaterThan(1000);
	});

	it("não tem buraco nem degrau ao longo da via, inclusive no fecho da volta", () => {
		let worst = 0;
		for (const d of [-4.9, -2, 0, 2, 4.9]) {
			let before = height(-0.05, d);
			let slope = NaN;
			for (let s = 0; s < length() + 1; s += 0.05) {
				if (!surface.sample(...at(s, d), 100, sample)) throw new Error(`sem piso em s = ${s}, d = ${d}`);
				const now = sample.height;
				const newSlope = (now - before) / 0.05;
				if (!Number.isNaN(slope)) worst = Math.max(worst, Math.abs(newSlope - slope));
				[before, slope] = [now, newSlope];
			}
		}
		expect(worst).toBeLessThan(0.004);
	});

	it("cada zona dá o seu material, só do lado em que está, com passagem gradual", () => {
		const material = (s: number, d: number) => {
			expect(surface.sample(...at(s, d), 100, sample)).toBe(true);
			const material: MutableMaterial = { ...SURFACES.asphalt };
			copyMaterial(sample, material);
			return material;
		};
		expect(material(300, 2)).toEqual(SURFACES.asphalt);
		// areia só à direita de 1262 a 1307 m, dos dois lados até 1357 m
		expect(material(1290, -2)).toEqual(SURFACES.asphalt);
		expect(material(1290, 2).grip).toBeCloseTo(SURFACES.compactSand.grip, 5);
		expect(material(1335, -2).rollingCoefficient).toBeCloseTo(SURFACES.compactSand.rollingCoefficient, 5);
		// onde os dois trechos de areia se encostam não há emenda
		expect(material(1307, 2).grip).toBeCloseTo(SURFACES.compactSand.grip, 5);
		// a zebra só vale na crista dela, fora da via
		expect(material(700, 6.2).grip).toBeCloseTo(SURFACES.kerb.grip, 1);
		expect(material(700, 4)).toEqual(SURFACES.asphalt);
		expect(material(1387, 2).grip).toBeCloseTo(SURFACES.wornAsphalt.grip, 5);
		let previous = material(1240, 2).grip;
		for (let s = 1240.1; s < 1380; s += 0.1) {
			const { grip } = material(s, 2);
			expect(Math.abs(grip - previous)).toBeLessThan(0.01);
			previous = grip;
		}
	});

	it("fora da via vale a planície, e o piso acima de maxY é ignorado", () => {
		expect(surface.sample(200, 60, 100, sample)).toBe(true);
		expect(sample).toEqual({ height: 0, normal: { x: 0, y: 1, z: 0 }, ...SURFACES.asphalt });
		const top = [...strip.heights].indexOf(Math.max(...strip.heights));
		const row = Math.floor(top / strip.columns);
		const [x, z] = at(row * strip.rowStep, 0);
		expect(surface.sample(x, z, 100, sample) && sample.height).toBeGreaterThan(7);
		expect(surface.sample(x, z, 3, sample) && sample.height).toBe(0);
	});
});
