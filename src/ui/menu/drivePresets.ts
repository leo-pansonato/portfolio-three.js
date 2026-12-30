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
		summary: "Como o carro sai de fábrica: a eletrônica corrige o erro antes que ele cresça.",
		settings: { abs: true, traction: true, stability: "normal", steering: true, counterSteer: true },
	},
	{
		name: "Esportivo",
		summary: "O carro escapa um pouco antes de a eletrônica agir.",
		settings: { abs: true, traction: true, stability: "sport", steering: true, counterSteer: true },
	},
	{
		name: "Pista",
		summary: "Sem estabilidade nem tração: a traseira solta, e o volante ajuda a segurá-la.",
		settings: { abs: true, traction: false, stability: "off", steering: true, counterSteer: true },
	},
];

export const CUSTOM_SUMMARY = "Uma combinação sua, fora dos modos prontos.";

export function findPreset(settings: Readonly<AssistSettings>): DrivePreset | null {
	return (
		DRIVE_PRESETS.find(({ settings: preset }) =>
			(Object.keys(preset) as (keyof AssistSettings)[]).every((name) => preset[name] === settings[name]),
		) ?? null
	);
}
