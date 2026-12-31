/** Mistura final do MurmurHash3: cada bit da entrada muda metade dos bits da saída */
function scramble(h: number): number {
	h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
	h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
	return h ^ (h >>> 16);
}

/** Incorpora um inteiro ao estado (passo do MurmurHash3) */
function mix(h: number, value: number): number {
	let k = Math.imul(value, 0xcc9e2d51);
	k = Math.imul((k << 15) | (k >>> 17), 0x1b873593);
	h ^= k;
	return (Math.imul((h << 13) | (h >>> 19), 5) + 0xe6546b64) | 0;
}

/**
 * Sorteio reproduzível: o número depende só dos argumentos, nunca do que foi sorteado antes. Assim a ordem de geração não
 * importa e um sistema (relevo, via, vegetação…) não consome números de outro.
 * @param system quem sorteia
 * @param i coordenadas do lugar, inteiras
 * @param n qual sorteio desse lugar
 * @returns inteiro sem sinal de 32 bits
 */
export function randomInteger(seed: number, system: number, i: number, j: number, n: number): number {
	return scramble(mix(mix(mix(mix(mix(0, seed), system), i), j), n) ^ 20) >>> 0;
}

/** O mesmo sorteio, em [0, 1) */
export function random(seed: number, system: number, i: number, j: number, n: number): number {
	return randomInteger(seed, system, i, j, n) / 4294967296;
}
