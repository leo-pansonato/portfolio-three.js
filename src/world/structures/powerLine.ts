import type Structures from "./Structures";

/** Rede elétrica ao lado da via: um poste de concreto a cada tantas linhas */
export const POLE_ROWS = 20;
/** Do fim do acostamento ao poste, na faixa de terreno que segue a pista (m) */
export const POLE_OFFSET = 2.3;
/** Poste: metade da largura no pé e no alto, altura sobre a pista e quanto entra no chão (m) */
export const POLE = { foot: 0.15, tip: 0.09, height: 9, depth: 1.2 };
/** Travessa: metades do comprimento e da espessura, e a altura do alto dela (m) */
export const CROSSARM = { length: 0.95, half: 0.05, top: 8.75 };
/** Isoladores, e os fios sobre eles: distância ao poste (m) */
export const INSULATOR = { half: 0.035, height: 0.16 };
export const WIRES = [-0.85, 0.35, 0.85] as const;
/** Quanto o fio desce no meio do vão (m), e em quantas retas ele é desenhado */
const SAG = 0.55;
const WIRE_STEPS = 10;
/** Sem postes a menos disto de uma ponte ou de um túnel (linhas) */
const CLEAR_ROWS = { bridge: 4, tunnel: 16 };

/** Há poste nesta linha da via? */
export function hasPole(structures: Structures, row: number): boolean {
	if (row < POLE_ROWS || row % POLE_ROWS !== 0) return false;
	for (let away = -CLEAR_ROWS.tunnel; away <= CLEAR_ROWS.tunnel; away += 4) {
		const near = structures.at(row + away);
		if (near && Math.abs(away) <= CLEAR_ROWS[near.kind]) return false;
	}
	return true;
}

/** Linhas com poste entre duas linhas da via, sem a última */
export function polesBetween(structures: Structures, from: number, to: number): number[] {
	const rows: number[] = [];
	for (let row = Math.ceil(from / POLE_ROWS) * POLE_ROWS; row < to; row += POLE_ROWS)
		if (hasPole(structures, row)) rows.push(row);
	return rows;
}

/**
 * Fios que saem de cada poste até o seguinte; um vão sem poste interrompe a rede
 * @param tip ponto em que o fio de número `wire` se prende no poste de uma linha (m)
 * @returns pares de pontos, um por reta
 */
export function buildWires(
	structures: Structures,
	rows: readonly number[],
	tip: (row: number, wire: number) => readonly [x: number, y: number, z: number],
): Float32Array {
	const points: number[] = [];
	for (const row of rows) {
		if (!hasPole(structures, row + POLE_ROWS)) continue;
		for (let wire = 0; wire < WIRES.length; wire++) {
			const a = tip(row, wire);
			const b = tip(row + POLE_ROWS, wire);
			for (let step = 0; step < WIRE_STEPS; step++) {
				for (const t of [step / WIRE_STEPS, (step + 1) / WIRE_STEPS]) {
					const drop = 4 * SAG * t * (1 - t);
					points.push(a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]) - drop, a[2] + t * (b[2] - a[2]));
				}
			}
		}
	}
	return Float32Array.from(points);
}
