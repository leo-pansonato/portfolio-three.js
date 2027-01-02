import { useControlName } from "../../prompts/Prompt";
import { Range, Toggle } from "../controls";
import { TabProps } from "./TabProps";

const VOLUMES = [
	{ name: "master", label: "Volume geral" },
	{ name: "engine", label: "Motor" },
	{ name: "surface", label: "Pneus e ambiente" },
] as const;

export default function SoundTab({ settings, state }: TabProps) {
	const { audio } = state;
	const shortcut = useControlName()("toggleAudio");
	return (
		<>
			<h2>Som</h2>
			<div className="menu-rows menu-rows--compact">
				<Toggle
					label="Som do jogo"
					hint={shortcut ? `${shortcut} durante o jogo` : undefined}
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
