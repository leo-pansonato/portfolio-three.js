import type { PostQuality } from "../../../render/PostProcessing";
import { keyLabel, resolveKeys } from "../../../settings/keys";
import { Choice, Range, Toggle } from "../controls";
import { TabProps } from "./TabProps";

const QUALITIES: { value: PostQuality; label: string; hint: string }[] = [
	{ value: "baixa", label: "Baixa", hint: "Mais desempenho, para computadores sem placa de vídeo dedicada" },
	{ value: "media", label: "Média", hint: "Equilíbrio entre imagem e desempenho. Recomendada" },
	{ value: "alta", label: "Alta", hint: "Melhor acabamento, para placas de vídeo mais potentes" },
];

const VOLUMES = [
	{ name: "master", label: "Volume geral" },
	{ name: "engine", label: "Motor" },
	{ name: "surface", label: "Pneus e ambiente" },
] as const;

export default function VideoSoundTab({ settings, state }: TabProps) {
	const { graphics, audio } = state;
	return (
		<>
			<h2>Vídeo</h2>
			<div className="menu-rows menu-rows--compact">
				<Choice
					label="Qualidade gráfica"
					hint={QUALITIES.find(({ value }) => value === graphics.quality)!.hint}
					value={graphics.quality}
					options={QUALITIES}
					onChange={(quality) => settings.set("graphics", { quality })}
				/>
				<Toggle
					label="Resolução automática"
					hint="Ajusta a resolução para manter 60 quadros por segundo"
					value={graphics.adaptiveResolution}
					onChange={(adaptiveResolution) => settings.set("graphics", { adaptiveResolution })}
				/>
			</div>
			<h2>Som</h2>
			<div className="menu-rows menu-rows--compact">
				<Toggle
					label="Som do jogo"
					hint={`Tecla ${keyLabel(resolveKeys(state.keys).toggleAudio[0] ?? "—")} durante o jogo`}
					value={!audio.muted}
					onChange={(on) => settings.set("audio", { muted: !on })}
				/>
				{VOLUMES.map(({ name, label }) => (
					<Range
						key={name}
						label={label}
						min={0}
						max={100}
						step={5}
						value={Math.round(audio[name] * 100)}
						format={(value) => `${value}%`}
						onChange={(value) => settings.set("audio", { [name]: value / 100 })}
					/>
				))}
			</div>
		</>
	);
}
