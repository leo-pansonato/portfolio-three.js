import type { AssistSettings } from "../../vehicle/assists/DriverAssists";

export interface DrivePreset {
	readonly name: string;
	readonly summary: string;
	readonly settings: Readonly<AssistSettings>;
}

/** Combinações prontas da eletrônica, da mais protegida à mais livre */
export const DRIVE_PRESETS: readonly DrivePreset[] = [
	{
		name: "Rua",
		summary: "Todas as assistências ligadas. Recomendado para começar.",
		settings: { abs: true, traction: true, stability: "normal", steering: true, counterSteer: true },
	},
	{
		name: "Esportivo",
		summary: "Permite pequenas derrapagens antes de corrigir.",
		settings: { abs: true, traction: true, stability: "sport", steering: true, counterSteer: true },
	},
	{
		name: "Pista",
		summary: "Sem controle de estabilidade nem de tração. Indicado para drift.",
		settings: { abs: true, traction: false, stability: "off", steering: true, counterSteer: true },
	},
];

export const CUSTOM_SUMMARY = "Combinação personalizada.";

export function findPreset(settings: Readonly<AssistSettings>): DrivePreset | null {
	return (
		DRIVE_PRESETS.find(({ settings: preset }) =>
			(Object.keys(preset) as (keyof AssistSettings)[]).every((name) => preset[name] === settings[name]),
		) ?? null
	);
}
