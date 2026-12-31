/** Trecho com piso ou borda diferente; posições em m ao longo do eixo */
export interface RoadZone {
	/** Areia compacta cobrindo o asfalto, asfalto gasto (ondulado) ou zebra na borda */
	kind: "sand" | "worn" | "kerb";
	/** Lado de quem percorre a via */
	side: "left" | "right" | "both";
	from: number;
	to: number;
}

/** Via fechada como dados: pontos de controle de uma B-spline cúbica uniforme, que ela aproxima sem tocar */
export interface RoadLayout {
	/** Do eixo à borda do asfalto (m) */
	halfWidth: number;
	/** x, z e altura do eixo (m) e superelevação (tangente; positiva com o lado direito mais baixo) */
	points: ReadonlyArray<readonly [x: number, z: number, height: number, bank: number]>;
	zones: readonly RoadZone[];
}
