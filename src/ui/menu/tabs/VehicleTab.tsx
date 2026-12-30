import type { VehicleDefinition } from "../../../data/vehicles";
import type { StabilityLevel } from "../../../vehicle/assists/DriverAssists";
import { ABS_SYMBOL, STABILITY_SYMBOL, TRACTION_SYMBOL } from "../../components/symbols";
import { COUNTER_STEER_RANGES } from "../../../settings/settings";
import { Choice, Range, SkewButton, Toggle } from "../controls";
import { CUSTOM_SUMMARY, DRIVE_PRESETS, findPreset } from "../drivePresets";
import { TabProps } from "./TabProps";

const DEGREES = 180 / Math.PI;

/** Ajuste fino do contraesterço, comum a todos os carros */
const COUNTER_STEER = [
	{ name: "strength", label: "Intensidade", hint: "100% = volante real solto" },
	{ name: "speed", label: "Rapidez", hint: "Do giro automático do volante" },
	{ name: "authority", label: "Seu comando", hint: "Virar para dentro abre o ângulo" },
] as const;

const percent = (value: number) => `${Math.round(value * 100)}%`;

interface VehicleTabProps extends TabProps {
	vehicleId: string;
	vehicle: Readonly<VehicleDefinition>;
}

/** Eletrônica do carro em uso; cada carro guarda a sua */
export default function VehicleTab({ settings, state, vehicleId, vehicle }: VehicleTabProps) {
	const assists = state.vehicles[vehicleId];
	const { stabilityName, stability } = vehicle.assists;
	const preset = findPreset(assists);
	const levels: { value: StabilityLevel; label: string }[] = [
		{ value: "off", label: "Desligado" },
		{ value: "sport", label: stability.sport.label },
		{ value: "normal", label: "Ligado" },
	];
	const slide =
		assists.stability === "off"
			? assists.counterSteer
				? "só o volante ajuda"
				: "não corrige"
			: `a partir de ${Math.round(stability[assists.stability].sideslipTolerance * DEGREES)}°`;
	const lamps = [
		assists.stability !== "normal" && {
			key: "stability",
			symbol: STABILITY_SYMBOL,
			caption: assists.stability === "off" ? "OFF" : stability.sport.label,
		},
		!assists.traction && { key: "traction", symbol: TRACTION_SYMBOL, caption: "OFF" },
		!assists.abs && { key: "abs", symbol: ABS_SYMBOL, caption: "OFF" },
	].filter((lamp) => lamp !== false);

	return (
		<>
			<h2>A eletrônica do seu {vehicle.name}</h2>
			<div className="menu-presets">
				{DRIVE_PRESETS.map((option) => (
					<SkewButton
						key={option.name}
						className="menu-preset"
						pressed={option === preset}
						onClick={() => settings.setAssists(vehicleId, option.settings)}
					>
						{option.name}
					</SkewButton>
				))}
			</div>
			<div className="menu-columns">
				<div className="menu-rows">
					<Choice
						icon={<Symbol>{STABILITY_SYMBOL}</Symbol>}
						label={`Estabilidade (${stabilityName})`}
						hint="Freia uma roda por vez para segurar a traseira"
						value={assists.stability}
						options={levels}
						onChange={(level) => settings.setAssists(vehicleId, { stability: level })}
					/>
					<Toggle
						icon={<Symbol>{TRACTION_SYMBOL}</Symbol>}
						label="Controle de tração"
						hint="Corta motor quando a roda patina"
						value={assists.traction}
						onChange={(traction) => settings.setAssists(vehicleId, { traction })}
					/>
					<Toggle
						icon={<Symbol>{ABS_SYMBOL}</Symbol>}
						label="ABS"
						hint="Impede o travamento na freada"
						value={assists.abs}
						onChange={(abs) => settings.setAssists(vehicleId, { abs })}
					/>
					<Toggle
						icon={null}
						label="Ajuda no volante"
						hint="Para no limite do pneu; o contraesterço fica livre"
						value={assists.steering}
						onChange={(steering) => settings.setAssists(vehicleId, { steering })}
					/>
					<Toggle
						icon={null}
						label="Contraesterço automático"
						hint="No drift, o volante vai sozinho. Ajustes abaixo: todos os carros"
						value={assists.counterSteer}
						onChange={(counterSteer) => settings.setAssists(vehicleId, { counterSteer })}
					/>
				</div>
				<aside className="menu-aside">
					<h3>{preset?.name ?? "Personalizado"}</h3>
					<p>{preset?.summary ?? CUSTOM_SUMMARY}</p>
					<dl>
						<dt>Traseira escapando</dt>
						<dd>{slide}</dd>
						<dt>Roda patinando</dt>
						<dd>{assists.traction ? "corta motor" : "por sua conta"}</dd>
						<dt>Freada forte</dt>
						<dd>{assists.abs ? "sem travar" : "pode travar"}</dd>
					</dl>
					<div className="menu-lamps">
						{lamps.map(({ key, symbol, caption }) => (
							<span key={key}>
								<Symbol>{symbol}</Symbol>
								{caption}
							</span>
						))}
						<small>{lamps.length > 0 ? "acesas no painel" : "Nenhuma luz acesa no painel"}</small>
					</div>
				</aside>
			</div>
			{assists.counterSteer && (
				<div className="menu-tuning" role="group" aria-label="Contraesterço, em todos os carros">
					{COUNTER_STEER.map(({ name, label, hint }) => (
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
				</div>
			)}
		</>
	);
}

function Symbol({ children }: { children: React.ReactNode }) {
	return (
		<svg className="menu-symbol" viewBox="-10 -9.500 20 19" aria-hidden>
			{children}
		</svg>
	);
}
