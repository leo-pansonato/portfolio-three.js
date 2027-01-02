import * as THREE from "three";
import type { CoarserLevel } from "../world/meshLevels";

/** Nenhum nível leve aparece mais perto que isto (m), vezes a ordem dele: a luz nas ondulações também ficaria mais lisa */
const NEAREST = 70;
/** Folga para voltar ao nível mais fino, que evita trocas repetidas (m) */
const SLACK = 12;

interface Level {
	readonly start: number;
	readonly count: number;
	/** Vale a partir desta distância do carro (m) */
	readonly from: number;
}

interface Piece {
	readonly geometry: THREE.BufferGeometry;
	/** No chão, em eixos do mundo (m) */
	readonly box: THREE.Box2;
	readonly levels: readonly Level[];
	current: number;
}

/**
 * Nível de detalhe dos pedaços do chão pela distância do carro. Todos os níveis ficam no mesmo buffer de índices: trocar
 * é só mudar o trecho desenhado, sem enviar nada à placa de vídeo.
 */
export default class GroundDetail {
	private readonly pieces = new Map<THREE.Mesh, Piece>();
	private readonly car = new THREE.Vector2(NaN, NaN);

	/** @param seenFrom distância em que um desvio de 1 m entre dois níveis deixa de ser visto (m) */
	constructor(private readonly seenFrom: number) {}

	/** Passa a cuidar de uma malha que já está no lugar; os índices dela viram o nível mais fino */
	add(mesh: THREE.Mesh, coarser: readonly CoarserLevel<Uint16Array | Uint32Array>[]): void {
		const { geometry } = mesh;
		const fine = geometry.index!.array as Uint16Array | Uint32Array;
		const all = new (fine instanceof Uint16Array ? Uint16Array : Uint32Array)(
			coarser.reduce((sum, { indices }) => sum + indices.length, fine.length),
		);
		all.set(fine);
		const levels: Level[] = [{ start: 0, count: fine.length, from: 0 }];
		let start = fine.length;
		coarser.forEach(({ indices, error }, i) => {
			all.set(indices, start);
			levels.push({ start, count: indices.length, from: Math.max(NEAREST * (i + 1), this.seenFrom * error) });
			start += indices.length;
		});
		geometry.computeBoundingBox();
		const { min, max } = geometry.boundingBox!;
		const { x, z } = mesh.position;
		const box = new THREE.Box2(new THREE.Vector2(min.x + x, min.z + z), new THREE.Vector2(max.x + x, max.z + z));
		geometry.setIndex(new THREE.BufferAttribute(all, 1));
		const piece: Piece = { geometry, box, levels, current: 0 };
		geometry.setDrawRange(0, fine.length);
		this.pieces.set(mesh, piece);
		this.choose(piece);
	}

	remove(mesh: THREE.Mesh): void {
		this.pieces.delete(mesh);
	}

	/** @param x posição do carro no mundo (m) */
	follow(x: number, z: number): void {
		const { car } = this;
		if (Math.max(Math.abs(x - car.x), Math.abs(z - car.y)) < SLACK / 4) return;
		car.set(x, z);
		for (const piece of this.pieces.values()) this.choose(piece);
	}

	private choose(piece: Piece): void {
		const { geometry, box, levels, current } = piece;
		const away = box.distanceToPoint(this.car);
		// antes do primeiro `follow`, não se sabe a distância: fica o mais fino
		let next = 0;
		levels.forEach(({ from }, i) => {
			if (away >= (i <= current ? from : from + SLACK)) next = i;
		});
		if (next === current) return;
		piece.current = next;
		geometry.setDrawRange(levels[next].start, levels[next].count);
	}
}
