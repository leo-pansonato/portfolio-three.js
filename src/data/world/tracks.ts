/** Lugares para dirigir, na ordem do menu */
export const TRACKS = {
	patio: { name: "Pátio", hint: "Asfalto plano e aberto" },
	estrada: { name: "Estrada sem fim", hint: "Gerada enquanto você dirige" },
	rodovia: { name: "Rodovia", hint: "Quatro faixas com trânsito" },
	prova: { name: "Pista de testes", hint: "Volta de 1,6 km com relevo" },
} as const;

/** Pistas geradas enquanto se dirige: cada número é uma diferente */
export function isEndless(id: TrackId): boolean {
	return id === "estrada" || id === "rodovia";
}

/** As estradas sem fim vão do número 1 a este */
export const MAX_ROAD_SEED = 999999;

/** A garagem do jogador: um lugar, mas não uma pista para escolher */
export const GARAGE = "garagem";

export type TrackId = keyof typeof TRACKS;
export type PlaceId = TrackId | typeof GARAGE;
export const TRACK_IDS = Object.keys(TRACKS) as TrackId[];
