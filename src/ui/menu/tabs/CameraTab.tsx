import { CameraMode } from "../../../data/vehicles";
import { SENSITIVITY_RANGE } from "../../../settings/settings";
import { useControlName } from "../../prompts/Prompt";
import { Choice, Range, Toggle } from "../controls";
import { TabProps } from "./TabProps";

const CAMERAS = [
	{ value: CameraMode.THIRD_PERSON, label: "Externa" },
	{ value: CameraMode.HOOD, label: "Capô" },
	{ value: CameraMode.FIRST_PERSON, label: "Interna" },
];

export default function CameraTab({ settings, state }: TabProps) {
	const { camera } = state;
	const shortcut = useControlName()("cycleCamera");
	return (
		<>
			<h2>Câmera</h2>
			<div className="menu-rows">
				<Choice
					label="Posição"
					hint={shortcut ? `${shortcut} durante o jogo` : undefined}
					value={camera.mode}
					options={CAMERAS}
					onChange={(mode) => settings.set("camera", { mode })}
				/>
				<Range
					label="Sensibilidade"
					hint="Ao olhar em volta"
					min={SENSITIVITY_RANGE[0]}
					max={SENSITIVITY_RANGE[1]}
					step={0.1}
					value={camera.sensitivity}
					format={(value) => `${Math.round(value * 100)}%`}
					onChange={(sensitivity) => settings.set("camera", { sensitivity })}
				/>
				<Toggle
					label="Inverter eixo vertical"
					value={camera.invertY}
					onChange={(invertY) => settings.set("camera", { invertY })}
				/>
				<Toggle
					label="Campo de visão dinâmico"
					hint="Amplia a visão conforme a velocidade"
					value={camera.dynamicFov}
					onChange={(dynamicFov) => settings.set("camera", { dynamicFov })}
				/>
				<Range
					label="Vibração"
					hint="Em alta velocidade e em piso irregular"
					min={0}
					max={1}
					step={0.1}
					value={camera.shake}
					format={(value) => `${Math.round(value * 100)}%`}
					onChange={(shake) => settings.set("camera", { shake })}
				/>
				<Toggle
					label="Estabilizar horizonte"
					hint="Reduz o balanço nas câmeras do capô e interna"
					value={camera.stableHorizon}
					onChange={(stableHorizon) => settings.set("camera", { stableHorizon })}
				/>
			</div>
		</>
	);
}
