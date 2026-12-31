/** Lugares para dirigir, na ordem do menu */
export const TRACKS = {
	patio: { name: "Pátio", hint: "Asfalto plano e aberto" },
	prova: { name: "Pista de testes", hint: "Volta de 1,6 km com relevo" },
} as const;

export type TrackId = keyof typeof TRACKS;
export const TRACK_IDS = Object.keys(TRACKS) as TrackId[];
