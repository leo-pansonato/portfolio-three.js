import { keyLabel, resolveKeys } from "../../../settings/keys";
import { Range, Toggle } from "../controls";
import { TabProps } from "./TabProps";

const VOLUMES = [
	{ name: "master", label: "Volume geral" },
	{ name: "engine", label: "Motor" },
	{ name: "surface", label: "Pneus, vento e batidas" },
] as const;

export default function AudioTab({ settings, state }: TabProps) {
	const { audio } = state;
	return (
		<>
			<h2>Som</h2>
			<div className="menu-rows">
				<Toggle
					label="Som do jogo"
					hint={`Também na tecla ${keyLabel(resolveKeys(state.keys).toggleAudio[0])}, dirigindo`}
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
