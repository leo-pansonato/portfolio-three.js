import { copyMaterial, MutableMaterial, SURFACES } from "../../data/surfaces";
import { Vec3Like } from "../../physics/PhysicsWorld";
import { SurfaceProbe, SurfaceSample } from "../SurfaceProbe";
import { MATERIAL_CHANNELS, RoadStrip } from "./RoadStrip";

/** Lado da célula do índice espacial (m) */
const CELL = 8;
/** Folga da fração entre linhas: um ponto exatamente sobre a linha pertence às duas, nunca a nenhuma */
const EDGE = 1e-9;
/** Um carro está na via se o centro dele fica a menos que isto da altura dela (m) */
const CAR_REACH = 2;

/**
 * Consulta do piso de uma via. Entre linhas da grade a altura segue uma Catmull-Rom, e entre colunas uma reta:
 * a inclinação ao longo da via não salta de uma linha para outra, então a emenda não se sente. Não guarda estado.
 */
export default class RoadSurface implements SurfaceProbe {
	/** Índice espacial: linhas que tocam cada célula, em `rowsInCell[cellStart[c] … cellStart[c + 1])` */
	private readonly cellStart: Uint32Array;
	private readonly rowsInCell: Uint16Array;
	private readonly minX: number;
	private readonly minZ: number;
	private readonly cellsX: number;
	private readonly cellsZ: number;

	/** Resultado de `project`: fração entre a linha e a seguinte, e distância ao eixo (m) */
	private fraction = 0;
	private offset = 0;
	/** Resultado de `evaluate`: altura (m), gradiente dela no mundo e material */
	private height = 0;
	private readonly material: MutableMaterial = { ...SURFACES.asphalt };
	private slopeX = 0;
	private slopeZ = 0;

	/** @param base piso em volta e por baixo da via; entre os dois vale o mais alto */
	constructor(
		readonly strip: RoadStrip,
		private readonly base: SurfaceProbe | null = null,
	) {
		const { rows, columns, axis, offsets, firstSpan, spans } = strip;
		// caixa de cada vão entre linhas, pelos quatro cantos
		const boxes = new Float64Array(rows * 4);
		let [minX, minZ, maxX, maxZ] = [Infinity, Infinity, -Infinity, -Infinity];
		for (let row = firstSpan; row < firstSpan + spans; row++) {
			const box = [Infinity, Infinity, -Infinity, -Infinity];
			for (const r of [row, (row + 1) % rows]) {
				for (const column of [0, columns - 1]) {
					const offset = offsets[r * columns + column];
					const x = axis[r * 4] + offset * axis[r * 4 + 2];
					const z = axis[r * 4 + 1] + offset * axis[r * 4 + 3];
					box[0] = Math.min(box[0], x);
					box[1] = Math.min(box[1], z);
					box[2] = Math.max(box[2], x);
					box[3] = Math.max(box[3], z);
				}
			}
			boxes.set(box, row * 4);
			minX = Math.min(minX, box[0]);
			minZ = Math.min(minZ, box[1]);
			maxX = Math.max(maxX, box[2]);
			maxZ = Math.max(maxZ, box[3]);
		}
		this.minX = minX;
		this.minZ = minZ;
		this.cellsX = Math.floor((maxX - minX) / CELL) + 1;
		this.cellsZ = Math.floor((maxZ - minZ) / CELL) + 1;

		const lists: number[][] = Array.from({ length: this.cellsX * this.cellsZ }, () => []);
		for (let row = firstSpan; row < firstSpan + spans; row++) {
			const [x0, z0, x1, z1] = [0, 1, 2, 3].map((i) =>
				Math.floor((boxes[row * 4 + i] - (i % 2 === 0 ? minX : minZ)) / CELL),
			);
			for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) lists[z * this.cellsX + x].push(row);
		}
		this.cellStart = new Uint32Array(lists.length + 1);
		lists.forEach((list, cell) => (this.cellStart[cell + 1] = this.cellStart[cell] + list.length));
		this.rowsInCell = Uint16Array.from(lists.flat());
	}

	sample(x: number, z: number, maxY: number, out: SurfaceSample): boolean {
		return this.sampleOver(this.base?.sample(x, z, maxY, out) ?? false, x, z, maxY, out);
	}

	/**
	 * Sobrepõe a via a um piso já consultado, se ela estiver mais alta
	 * @param found já há piso em `out`
	 */
	sampleOver(found: boolean, x: number, z: number, maxY: number, out: SurfaceSample): boolean {
		const cell = this.cellAt(x, z);
		if (cell < 0) return found;
		for (let i = this.cellStart[cell]; i < this.cellStart[cell + 1]; i++) {
			const row = this.rowsInCell[i];
			if (!this.project(row, x, z) || !this.evaluate(row)) continue;
			if (this.height > maxY || (found && this.height <= out.height)) continue;
			found = true;
			out.height = this.height;
			copyMaterial(this.material, out);
			const scale = 1 / Math.sqrt(1 + this.slopeX * this.slopeX + this.slopeZ * this.slopeZ);
			out.normal.x = -this.slopeX * scale;
			out.normal.y = scale;
			out.normal.z = -this.slopeZ * scale;
		}
		return found;
	}

	roadDirection({ x, y, z }: Readonly<Vec3Like>, margin: number, out: { x: number; z: number }): boolean {
		const cell = this.cellAt(x, z);
		if (cell < 0) return false;
		const { axis, halfWidth, rows } = this.strip;
		for (let i = this.cellStart[cell]; i < this.cellStart[cell + 1]; i++) {
			const row = this.rowsInCell[i];
			if (!this.project(row, x, z) || Math.abs(this.offset) > halfWidth - margin) continue;
			if (!this.evaluate(row) || Math.abs(y - this.height) > CAR_REACH) continue;
			// a frente da via é o caminho entre as duas linhas
			const next = (row + 1) % rows;
			const stepX = axis[next * 4] - axis[row * 4];
			const stepZ = axis[next * 4 + 1] - axis[row * 4 + 1];
			const length = Math.sqrt(stepX * stepX + stepZ * stepZ);
			out.x = stepX / length;
			out.z = stepZ / length;
			return true;
		}
		return false;
	}

	/** Célula do índice espacial em (x, z); −1 fora dele */
	private cellAt(x: number, z: number): number {
		const cellX = Math.floor((x - this.minX) / CELL);
		const cellZ = Math.floor((z - this.minZ) / CELL);
		if (cellX < 0 || cellZ < 0 || cellX >= this.cellsX || cellZ >= this.cellsZ) return -1;
		return cellZ * this.cellsX + cellX;
	}

	/** Acha `fraction` e `offset` do ponto no vão que começa em `row`; false se ele está fora do vão */
	private project(row: number, x: number, z: number): boolean {
		const { axis, rows } = this.strip;
		const a = row * 4;
		const b = ((row + 1) % rows) * 4;
		const stepX = axis[b] - axis[a];
		const stepZ = axis[b + 1] - axis[a + 1];
		const turnX = axis[b + 2] - axis[a + 2];
		const turnZ = axis[b + 3] - axis[a + 3];
		const px = x - axis[a];
		const pz = z - axis[a + 1];
		// ponto = eixo(u) + offset · direita(u), ambos lineares em u: o produto vetorial zera em u. O termo quadrático é
		// quase nulo (o eixo e a variação da direita são paralelos), então duas correções de Newton bastam
		const c0 = px * axis[a + 3] - pz * axis[a + 2];
		const c1 = px * turnZ - pz * turnX - (stepX * axis[a + 3] - stepZ * axis[a + 2]);
		const c2 = stepZ * turnX - stepX * turnZ;
		let u = -c0 / c1;
		for (let i = 0; i < 2; i++) u -= (c0 + u * (c1 + u * c2)) / (c1 + 2 * u * c2);
		if (!(u >= -EDGE && u <= 1 + EDGE)) return false;
		const rightX = axis[a + 2] + u * turnX;
		const rightZ = axis[a + 3] + u * turnZ;
		this.fraction = u;
		this.offset = ((px - u * stepX) * rightX + (pz - u * stepZ) * rightZ) / (rightX * rightX + rightZ * rightZ);
		return true;
	}

	/** Distância ao eixo (m) de uma coluna entre duas linhas, dadas pelo começo delas em `offsets` */
	private offsetAt(from: number, to: number, column: number, u: number): number {
		const { offsets } = this.strip;
		return offsets[from + column] + u * (offsets[to + column] - offsets[from + column]);
	}

	/** Um canal do material entre quatro células, pela média ponderada */
	private materialAt(from: number, to: number, column: number, component: number, u: number, v: number): number {
		const { materials } = this.strip;
		const near = (from + column) * MATERIAL_CHANNELS + component;
		const far = (to + column) * MATERIAL_CHANNELS + component;
		const left = materials[near] + u * (materials[far] - materials[near]);
		const right =
			materials[near + MATERIAL_CHANNELS] +
			u * (materials[far + MATERIAL_CHANNELS] - materials[near + MATERIAL_CHANNELS]);
		return left + v * (right - left);
	}

	/** Altura, gradiente e material no ponto projetado; false se ele está além do pé do talude */
	private evaluate(row: number): boolean {
		const { axis, columns, heights, offsets, rows } = this.strip;
		const u = this.fraction;
		const d = this.offset;
		const next = (row + 1) % rows;
		const from = row * columns;
		const to = next * columns;
		if (d < this.offsetAt(from, to, 0, u) || d > this.offsetAt(from, to, columns - 1, u)) return false;
		let column = 0;
		while (column < columns - 2 && d > this.offsetAt(from, to, column + 1, u)) column++;

		const inner = this.offsetAt(from, to, column, u);
		const width = this.offsetAt(from, to, column + 1, u) - inner;
		const v = (d - inner) / width;

		this.material.grip = this.materialAt(from, to, column, 0, u, v);
		this.material.rollingCoefficient = this.materialAt(from, to, column, 1, u, v);
		this.material.roughness = this.materialAt(from, to, column, 2, u, v);
		this.material.looseness = this.materialAt(from, to, column, 3, u, v);

		// pesos da Catmull-Rom e das derivadas em u
		const before = ((row + rows - 1) % rows) * columns;
		const after = ((row + 2) % rows) * columns;
		const u2 = u * u;
		const u3 = u2 * u;
		const w0 = 0.5 * (-u3 + 2 * u2 - u);
		const w1 = 0.5 * (3 * u3 - 5 * u2 + 2);
		const w2 = 0.5 * (-3 * u3 + 4 * u2 + u);
		const w3 = 0.5 * (u3 - u2);
		const g0 = 0.5 * (-3 * u2 + 4 * u - 1);
		const g1 = 0.5 * (9 * u2 - 10 * u);
		const g2 = 0.5 * (-9 * u2 + 8 * u + 1);
		const g3 = 0.5 * (3 * u2 - 2 * u);
		const h0 = heights[before + column];
		const h1 = heights[from + column];
		const h2 = heights[to + column];
		const h3 = heights[after + column];
		const k0 = heights[before + column + 1];
		const k1 = heights[from + column + 1];
		const k2 = heights[to + column + 1];
		const k3 = heights[after + column + 1];
		const left = w0 * h0 + w1 * h1 + w2 * h2 + w3 * h3;
		const right = w0 * k0 + w1 * k1 + w2 * k2 + w3 * k3;
		this.height = left + v * (right - left);
		const alongLeft = g0 * h0 + g1 * h1 + g2 * h2 + g3 * h3;
		const alongRight = g0 * k0 + g1 * k1 + g2 * k2 + g3 * k3;
		const heightU = alongLeft + v * (alongRight - alongLeft);
		const across = (right - left) / width;

		// derivada do ponto em u com v fixo: anda no eixo, gira a direita e acompanha as colunas que se afastam
		const a = row * 4;
		const b = next * 4;
		const turnX = axis[b + 2] - axis[a + 2];
		const turnZ = axis[b + 3] - axis[a + 3];
		const rightX = axis[a + 2] + u * turnX;
		const rightZ = axis[a + 3] + u * turnZ;
		const innerU = offsets[to + column] - offsets[from + column];
		const outerU = offsets[to + column + 1] - offsets[from + column + 1];
		const spread = innerU + v * (outerU - innerU);
		const alongX = axis[b] - axis[a] + d * turnX + spread * rightX;
		const alongZ = axis[b + 1] - axis[a + 1] + d * turnZ + spread * rightZ;
		// gradiente g: g · direita = across e g · along = heightU
		const determinant = alongX * rightZ - alongZ * rightX;
		this.slopeX = (heightU * rightZ - across * alongZ) / determinant;
		this.slopeZ = (across * alongX - heightU * rightX) / determinant;
		return true;
	}
}
