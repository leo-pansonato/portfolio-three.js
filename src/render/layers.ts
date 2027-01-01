/** Camada (THREE.Layers) da madrugada, a abertura; o cenário definitivo usa a camada 0 */
export const NIGHT_LAYER = 1;
/** Camada do que o piso da garagem reflete; quem está nela continua nas outras */
export const MIRROR_LAYER = 2;

/**
 * Ordem dos opacos: o Three.js os separa por material, não por distância. O piso fica por último, só nos pontos que
 * carros e árvores deixaram livres: é o material que mais custa por ponto.
 */
export enum DrawOrder {
	FAR_PLANTS = 1,
	GROUND = 2,
}
