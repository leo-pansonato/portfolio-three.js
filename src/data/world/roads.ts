/** Largura de cada faixa (m) */
export const LANE_WIDTH = 3.75;
/** Até onde o asfalto passa da pintura da borda (m); daí em diante é acostamento */
export const PAVED_EDGE = 1.1;

/** Como uma via gerada é: largura, faixas e limites do traçado */
export interface RoadShape {
	/** Do eixo à borda do asfalto (m) */
	readonly halfWidth: number;
	/** Faixas pintadas */
	readonly lanes: number;
	/** z do eixo no começo (m): a largada, em z = 3, fica na faixa da direita */
	readonly startZ: number;
	/** Raio mínimo de curva (m) e quanto o sorteio soma a ele, em trecho travado e em trecho veloz */
	readonly minRadius: number;
	readonly extraRadius: readonly [number, number];
	/** Maior ângulo de uma curva (rad), em trecho travado e em trecho veloz, e o menor */
	readonly turnAngle: readonly [number, number];
	readonly minAngle: number;
	/** Trecho em que a curvatura entra e sai (m), em trecho travado e em trecho veloz */
	readonly ramp: readonly [number, number];
	/** Menor e maior reta (m), em trecho travado e em trecho veloz */
	readonly straight: readonly [readonly [number, number], readonly [number, number]];
	/** Inclinação máxima (m por m) e raio mínimo de cristas e vales (m) */
	readonly maxGrade: number;
	readonly minVerticalRadius: number;
	/** Os mesmos limites nas ladeiras e dunas, que são poucas: na crista o carro fica leve, sem decolar */
	readonly steep: { readonly maxGrade: number; readonly minVerticalRadius: number };
	/** Curvatura em que a superelevação chega à metade do limite (1/m) */
	readonly halfBankCurvature: number;
}

/** Estrada de duas faixas, sinuosa, para passear */
export const COUNTRY_ROAD: RoadShape = {
	halfWidth: 5,
	lanes: 2,
	startZ: 1.1,
	minRadius: 120,
	extraRadius: [90, 700],
	turnAngle: [1.9, 0.9],
	minAngle: 0.35,
	ramp: [60, 120],
	straight: [
		[60, 220],
		[150, 650],
	],
	maxGrade: 0.07,
	minVerticalRadius: 1400,
	steep: { maxGrade: 0.13, minVerticalRadius: 600 },
	halfBankCurvature: 0.0025,
};

/** Rodovia de quatro faixas no mesmo sentido: curvas abertas, para andar a mais de 200 km/h entre os outros carros */
export const HIGHWAY: RoadShape = {
	halfWidth: 10,
	lanes: 4,
	startZ: -2.6,
	minRadius: 420,
	extraRadius: [300, 1600],
	turnAngle: [1.1, 0.6],
	minAngle: 0.15,
	ramp: [120, 200],
	straight: [
		[120, 400],
		[250, 900],
	],
	maxGrade: 0.045,
	minVerticalRadius: 5000,
	steep: { maxGrade: 0.1, minVerticalRadius: 700 },
	halfBankCurvature: 0.0012,
};
