/** Pistas para dirigir, geradas enquanto se anda: cada número é uma diferente. Na ordem do seletor da garagem */
export const TRACKS = {
	rodovia: { name: "Rodovia" },
	estrada: { name: "Estrada sem fim" },
} as const;

/** As pistas vão do número 1 a este */
export const MAX_ROAD_SEED = 999999;

/** A garagem do jogador: um lugar, mas não uma pista para escolher */
export const GARAGE = "garagem";

export type TrackId = keyof typeof TRACKS;
export type PlaceId = TrackId | typeof GARAGE;
export const TRACK_IDS = Object.keys(TRACKS) as TrackId[];
