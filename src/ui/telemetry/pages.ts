/** Páginas da telemetria, na ordem em que se passa por elas */
export const TELEMETRY_PAGES = [
	{ id: "geral", title: "Geral" },
	{ id: "carroceria", title: "Carroceria" },
	{ id: "pneus", title: "Pneus" },
	{ id: "aderencia", title: "Aderência" },
	{ id: "suspensao", title: "Suspensão" },
	{ id: "freios", title: "Freios" },
	{ id: "assistencias", title: "Assistências" },
	{ id: "desempenho", title: "Desempenho" },
] as const;

export type TelemetryPageId = (typeof TELEMETRY_PAGES)[number]["id"];

/** Página `step` posições adiante (ou atrás, se negativo), dando a volta */
export function turnPage(page: TelemetryPageId, step: number): TelemetryPageId {
	const count = TELEMETRY_PAGES.length;
	const index = TELEMETRY_PAGES.findIndex(({ id }) => id === page);
	return TELEMETRY_PAGES[(index + step + count) % count].id;
}
