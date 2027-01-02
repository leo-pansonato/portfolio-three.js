/** Um nível mais leve de uma malha do chão: usa os mesmos vértices, com menos triângulos */
export interface CoarserLevel<Indices extends Uint16Array | Uint32Array> {
	readonly indices: Indices;
	/** Maior distância entre ele e a malha inteira (m) */
	readonly error: number;
}
