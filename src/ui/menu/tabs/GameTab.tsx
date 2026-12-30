import { CameraMode } from "../../../data/vehicles";
import { keyLabel, resolveKeys } from "../../../settings/keys";
import { SENSITIVITY_RANGE, SpeedUnit } from "../../../settings/settings";
import { Choice, Range, SkewButton, Toggle } from "../controls";
import type { MenuActions } from "../mountMenu";
import { TabProps } from "./TabProps";

const CAMERAS = [
	{ value: CameraMode.THIRD_PERSON, label: "Externa" },
	{ value: CameraMode.HOOD, label: "Capô" },
	{ value: CameraMode.FIRST_PERSON, label: "Cockpit" },
];

const UNITS: { value: SpeedUnit; label: string }[] = [
	{ value: "kmh", label: "km/h" },
	{ value: "mph", label: "mph" },
];

export default function GameTab({ settings, state, actions }: TabProps & { actions: MenuActions }) {
	const { game, camera } = state;
	return (
		<>
			<h2>Pausa</h2>
			<div className="menu-rows">
				<Choice
					label="Câmera"
					hint={`Também na tecla ${keyLabel(resolveKeys(state.keys).cycleCamera[0])}, dirigindo`}
					value={camera.mode}
					options={CAMERAS}
					onChange={(mode) => settings.set("camera", { mode })}
				/>
				<Range
					label="Sensibilidade do olhar"
					hint="Mouse e analógico direito"
					min={SENSITIVITY_RANGE[0]}
					max={SENSITIVITY_RANGE[1]}
					step={0.1}
					value={camera.sensitivity}
					format={(value) => `${value.toFixed(1).replace(".", ",")}×`}
					onChange={(sensitivity) => settings.set("camera", { sensitivity })}
				/>
				<Toggle
					label="Inverter o olhar vertical"
					hint="Mouse para a frente olha para baixo"
					value={camera.invertY}
					onChange={(invertY) => settings.set("camera", { invertY })}
				/>
				<Choice
					label="Velocidade"
					value={game.speedUnit}
					options={UNITS}
					onChange={(speedUnit) => settings.set("game", { speedUnit })}
				/>
			</div>
			<div className="menu-actions">
				<SkewButton onClick={actions.resetVehicle}>Reposicionar o carro</SkewButton>
			</div>
		</>
	);
}
