import type { VehicleDefinition } from "../../../data/vehicles";
import { COUNTER_STEER_RANGES, STEERING_RANGES } from "../../../settings/settings";
import type { StabilityLevel } from "../../../vehicle/assists/DriverAssists";
import { TRANSMISSION_MODES } from "../../../vehicle/GearSelector";
import { TRANSMISSION_NAMES } from "../../format";
import { useControlName } from "../../prompts/Prompt";
import { Choice, Range, SkewButton, Toggle } from "../controls";
import { CUSTOM_SUMMARY, DRIVE_PRESETS, findPreset } from "../drivePresets";
import { TabProps } from "./TabProps";

const percent = (value: number) => `${Math.round(value * 100)}%`;

/** Ajuste da assistência de drift, comum a todos os carros */
const DRIFT = [
	{ name: "strength", label: "Intensidade", hint: "Quanto o volante corrige sozinho" },
	{ name: "speed", label: "Rapidez", hint: "Velocidade da correção" },
	{ name: "authority", label: "Seu controle", hint: "Quanto você consegue abrir o drift" },
] as const;

/** Resposta do volante, comum a todos os carros */
const STEERING = [
	{ name: "speed", label: "Rapidez em velocidade", hint: "Menor deixa o carro mais calmo", format: percent },
	{
		name: "stickCurve",
		label: "Precisão do analógico",
		hint: "Suaviza os movimentos pequenos",
		format: (value: number) => percent((value - 1) / 2),
	},
	{ name: "deadzone", label: "Zona morta do analógico", hint: "Folga no centro do controle", format: percent },
] as const;

const TRANSMISSIONS = TRANSMISSION_MODES.map((value) => ({ value, label: TRANSMISSION_NAMES[value] }));

const STABILITY_LEVELS: { value: StabilityLevel; label: string }[] = [
	{ value: "off", label: "Desligado" },
	{ value: "sport", label: "Esportivo" },
	{ value: "normal", label: "Ligado" },
];

interface DrivingTabProps extends TabProps {
	vehicleId: string;
	vehicle: Readonly<VehicleDefinition>;
}

/** Câmbio e assistências do carro em uso; cada carro guarda os seus */
export default function DrivingTab({ settings, state, vehicleId, vehicle }: DrivingTabProps) {
	const assists = state.vehicles[vehicleId];
	const preset = findPreset(assists);
	const controlName = useControlName();
	const [shiftUp, shiftDown] = [controlName("shiftUp"), controlName("shiftDown")];
	const shiftKeys = shiftUp ? `${shiftUp} sobe e ${shiftDown} reduz` : "Você troca as marchas";
	return (
		<>
			<h2>Direção do {vehicle.name}</h2>
			<div className="menu-presets" role="group" aria-label="Modo de direção">
				{DRIVE_PRESETS.map((option) => (
					<SkewButton
						key={option.name}
						className="menu-preset"
						pressed={option === preset}
						onClick={() => settings.setVehicle(vehicleId, option.settings)}
					>
						{option.name}
					</SkewButton>
				))}
			</div>
			<p className="menu-lead">{preset?.summary ?? CUSTOM_SUMMARY}</p>
			<div className="menu-columns">
				<div className="menu-rows menu-rows--compact">
					<Choice
						label="Câmbio"
						hint={assists.transmission === "manual" ? shiftKeys : "Troca as marchas para você"}
						value={assists.transmission}
						options={TRANSMISSIONS}
						onChange={(transmission) => settings.setVehicle(vehicleId, { transmission })}
					/>
					<Choice
						label="Controle de estabilidade"
						hint="Evita que o carro rode nas curvas"
						value={assists.stability}
						options={STABILITY_LEVELS}
						onChange={(stability) => settings.setVehicle(vehicleId, { stability })}
					/>
					<Toggle
						label="Controle de tração"
						hint="Reduz a potência quando as rodas patinam"
						value={assists.traction}
						onChange={(traction) => settings.setVehicle(vehicleId, { traction })}
					/>
					<Toggle
						label="Freios ABS"
						hint="Evita que as rodas travem ao frear"
						value={assists.abs}
						onChange={(abs) => settings.setVehicle(vehicleId, { abs })}
					/>
					<Toggle
						label="Assistência de direção"
						hint="Limita o volante para os pneus não perderem aderência"
						value={assists.steering}
						onChange={(steering) => settings.setVehicle(vehicleId, { steering })}
					/>
					<Toggle
						label="Assistência de drift"
						hint="Vira o volante para segurar a derrapagem"
						value={assists.counterSteer}
						onChange={(counterSteer) => settings.setVehicle(vehicleId, { counterSteer })}
					/>
				</div>
				<aside className="menu-aside">
					<h3>Volante</h3>
					<p>Vale para todos os carros.</p>
					{STEERING.map(({ name, ...row }) => (
						<Range
							key={name}
							{...row}
							min={STEERING_RANGES[name][0]}
							max={STEERING_RANGES[name][1]}
							step={name === "deadzone" ? 0.01 : 0.1}
							value={state.steering[name]}
							onChange={(value) => settings.set("steering", { [name]: value })}
						/>
					))}
					{assists.counterSteer && <h3>Drift</h3>}
					{assists.counterSteer &&
						DRIFT.map(({ name, label, hint }) => (
							<Range
								key={name}
								label={label}
								hint={hint}
								min={COUNTER_STEER_RANGES[name][0]}
								max={COUNTER_STEER_RANGES[name][1]}
								step={0.05}
								value={state.counterSteer[name]}
								format={percent}
								onChange={(value) => settings.set("counterSteer", { [name]: value })}
							/>
						))}
				</aside>
			</div>
		</>
	);
}
