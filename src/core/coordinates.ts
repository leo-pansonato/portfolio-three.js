/** Lado de um setor e de uma célula do terreno e comprimento de um trecho de via (m): potências de 2, limites exatos */
export const SECTOR_SIZE = 4096;
export const CELL_SIZE = 128;
export const SEGMENT_LENGTH = 256;

const CELLS_PER_SECTOR = SECTOR_SIZE / CELL_SIZE;

/** Lugar no mundo: setor inteiro e posição dentro dele, com x e z em [0, 4096) m. A precisão é a mesma em todo lugar */
export interface GlobalPosition {
	sectorX: number;
	sectorZ: number;
	x: number;
	y: number;
	z: number;
}

/** Posição em relação à origem da bolha simulada (m), a que a física e o desenho usam */
export interface LocalPosition {
	x: number;
	y: number;
	z: number;
}

/** Posição numa via: distância ao longo dela, crescente de A para B, e distância ao eixo, positiva à direita (m) */
export interface RoutePosition {
	routeId: string;
	s: number;
	d: number;
}

export function createGlobalPosition(): GlobalPosition {
	return { sectorX: 0, sectorZ: 0, x: 0, y: 0, z: 0 };
}

/** Traz x e z para dentro do setor, ajustando o índice dele. Altera e devolve `position` */
export function normalize(position: GlobalPosition): GlobalPosition {
	const acrossX = Math.floor(position.x / SECTOR_SIZE);
	const acrossZ = Math.floor(position.z / SECTOR_SIZE);
	position.sectorX += acrossX;
	position.sectorZ += acrossZ;
	position.x -= acrossX * SECTOR_SIZE;
	position.z -= acrossZ * SECTOR_SIZE;
	// um negativo minúsculo arredonda para o próprio limite, que já é do setor seguinte
	if (position.x === SECTOR_SIZE) {
		position.sectorX++;
		position.x = 0;
	}
	if (position.z === SECTOR_SIZE) {
		position.sectorZ++;
		position.z = 0;
	}
	return position;
}

/** @param origin onde fica o zero local */
export function toGlobal(
	origin: Readonly<GlobalPosition>,
	local: Readonly<LocalPosition>,
	out: GlobalPosition,
): GlobalPosition {
	out.sectorX = origin.sectorX;
	out.sectorZ = origin.sectorZ;
	out.x = origin.x + local.x;
	out.y = origin.y + local.y;
	out.z = origin.z + local.z;
	return normalize(out);
}

/** @param origin onde fica o zero local */
export function toLocal<T extends LocalPosition>(
	origin: Readonly<GlobalPosition>,
	position: Readonly<GlobalPosition>,
	out: T,
): T {
	out.x = (position.sectorX - origin.sectorX) * SECTOR_SIZE + (position.x - origin.x);
	out.y = position.y - origin.y;
	out.z = (position.sectorZ - origin.sectorZ) * SECTOR_SIZE + (position.z - origin.z);
	return out;
}

/** Índice global inteiro da célula num eixo (o par x, z identifica a célula) */
export function cellIndex(sector: number, coordinate: number): number {
	return sector * CELLS_PER_SECTOR + Math.floor(coordinate / CELL_SIZE);
}

/** Índice do trecho da via em `s` (m) */
export function segmentIndex(s: number): number {
	return Math.floor(s / SEGMENT_LENGTH);
}
