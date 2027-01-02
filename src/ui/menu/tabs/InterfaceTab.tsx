import type { PadControl } from "../../../input/InputBindings";
import type { VehicleDefinition } from "../../../data/vehicles";
import { formatQuantity, IMPERIAL_UNITS, METRIC_UNITS, UNITS, UnitSettings } from "../../../settings/units";
import { HUD_MODES } from "../../../settings/settings";
import { HUD_MODE_NAMES } from "../../format";
import { useControlName } from "../../prompts/Prompt";
import { Choice, SkewButton, Toggle } from "../controls";
import { TabProps } from "./TabProps";

const SYSTEMS = [
	{ name: "Métrico", units: METRIC_UNITS },
	{ name: "Imperial", units: IMPERIAL_UNITS },
];

const QUANTITIES: readonly { kind: keyof UnitSettings; label: string }[] = [
	{ kind: "speed", label: "Velocidade e distância" },
	{ kind: "temperature", label: "Temperatura" },
	{ kind: "power", label: "Potência" },
	{ kind: "torque", label: "Torque" },
	{ kind: "weight", label: "Peso" },
];

const HUD_OPTIONS = HUD_MODES.map((value) => ({ value, label: HUD_MODE_NAMES[value] }));

const RPM_TO_RADIANS = Math.PI / 30;

interface InterfaceTabProps extends TabProps {
	vehicle: Readonly<VehicleDefinition>;
}

export default function InterfaceTab({ settings, state, vehicle }: InterfaceTabProps) {
	const { units, telemetry, hud } = state;
	const controlName = useControlName();
	const withShortcut = (hint: string, control: PadControl) => [hint, controlName(control)].filter(Boolean).join(". ");
	const { torqueCurve, topSpeed } = vehicle.powertrain;
	const facts = [
		[
			"Potência",
			formatQuantity(
				"power",
				Math.max(...torqueCurve.map(({ rpm, torque }) => rpm * RPM_TO_RADIANS * torque)),
				units,
			),
		],
		["Torque", formatQuantity("torque", Math.max(...torqueCurve.map(({ torque }) => torque)), units)],
		["Peso", formatQuantity("weight", vehicle.physics.mass, units)],
		["Velocidade máxima", formatQuantity("speed", topSpeed, units)],
	];
	return (
		<>
			<h2>Interface</h2>
			<div className="menu-columns">
				<div>
					<div className="menu-presets" role="group" aria-label="Sistema de unidades">
						{SYSTEMS.map((system) => (
							<SkewButton
								key={system.name}
								className="menu-preset"
								pressed={QUANTITIES.every(({ kind }) => units[kind] === system.units[kind])}
								onClick={() => settings.set("units", system.units)}
							>
								{system.name}
							</SkewButton>
						))}
					</div>
					<div className="menu-rows menu-rows--compact">
						{QUANTITIES.map(({ kind, label }) => (
							<Choice
								key={kind}
								label={label}
								value={units[kind] as string}
								options={Object.entries(UNITS[kind]).map(([value, unit]) => ({
									value,
									label: unit.label,
								}))}
								onChange={(unit) => settings.set("units", { [kind]: unit })}
							/>
						))}
						<Choice
							label="Painel"
							hint={withShortcut("No automático, só a velocidade fica quando você passeia", "cycleHud")}
							value={hud.mode}
							options={HUD_OPTIONS}
							onChange={(mode) => settings.set("hud", { mode })}
						/>
						<Toggle
							label="Telemetria"
							hint={withShortcut(
								"Dados do carro em tempo real, no lugar do conta-giros",
								"toggleTelemetry",
							)}
							value={telemetry.open}
							onChange={(open) => settings.set("telemetry", { open })}
						/>
					</div>
				</div>
				<aside className="menu-aside">
					<h3>{vehicle.name}</h3>
					<p>Ficha técnica nas unidades escolhidas.</p>
					<dl>
						{facts.map(([label, value]) => (
							<div key={label}>
								<dt>{label}</dt>
								<dd>{value}</dd>
							</div>
						))}
					</dl>
				</aside>
			</div>
		</>
	);
}
