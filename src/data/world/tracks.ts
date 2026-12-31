/** Lugares para dirigir, na ordem do menu */
export const TRACKS = {
	patio: { name: "Pátio", hint: "Asfalto plano e aberto" },
	estrada: { name: "Estrada sem fim", hint: "Gerada enquanto você dirige" },
	prova: { name: "Pista de testes", hint: "Volta de 1,6 km com relevo" },
} as const;

/** As estradas sem fim vão do número 1 a este */
export const MAX_ROAD_SEED = 999999;

export type TrackId = keyof typeof TRACKS;
export const TRACK_IDS = Object.keys(TRACKS) as TrackId[];
