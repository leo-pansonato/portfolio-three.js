import { CSSProperties, useMemo } from "react";

import { VEHICLE_DEFINITIONS } from "../../../data/vehicles";
import type { VehicleBuild } from "../../../data/vehicles/build";
import type { PartKind, VehicleParts } from "../../../data/vehicles/parts";
import {
	isUnlocked,
	sameTuning,
	STOCK_TUNING,
	Tuning,
	TuningKind,
	tuningNeed,
	tuningRange,
} from "../../../data/vehicles/tuning";
import type { VehicleDefinition } from "../../../data/vehicles/types";
import { buildVehicle } from "../../../game/garage/buildVehicle";
import type { UnitSettings } from "../../../settings/units";
import { SkewButton } from "../../menu/controls";
import type { MenuActions } from "../../menu/mountMenu";
import GearChart from "./GearChart";
import { LEVEL_NAMES, PARTS } from "./partTexts";
import { TUNE_SECTIONS, TuneGroup, tunedValue } from "./tuneSections";
import { useTuningDraft } from "./useTuningDraft";

interface FineTuneProps {
	vehicleId: string;
	/** Peças instaladas, que dizem o que dá para ajustar, e o ajuste guardado */
	build: VehicleBuild;
	actions: MenuActions;
	units: UnitSettings;
	section: number;
	onSection(section: number): void;
	/** Vai à peça que falta */
	onOpenPart(kind: PartKind): void;
}

/** Ajuste fino: as nove áreas em abas e uma barra para cada valor */
export default function FineTune(props: FineTuneProps) {
	const { vehicleId, build, actions, units, section, onSection, onOpenPart } = props;
	const { parts } = build;
	const vehicle = VEHICLE_DEFINITIONS[vehicleId];
	const { tuning, change } = useTuningDraft(actions, vehicleId, build.tuning);
	const car = useMemo(() => buildVehicle(vehicle, { parts, tuning }), [vehicle, parts, tuning]);
	const { name, groups } = TUNE_SECTIONS[section];
	return (
		<>
			<div className="tuning-tabs" role="tablist">
				{TUNE_SECTIONS.map((other, i) => (
					<button
						key={other.name}
						type="button"
						role="tab"
						aria-selected={i === section}
						onClick={() => onSection(i)}
					>
						{other.name}
					</button>
				))}
			</div>
			<div className="tuning-sheet" key={name} role="tabpanel" aria-label={name}>
				{name === "Marchas" && <GearChart car={car} units={units} />}
				{groups.map((group) => (
					<Group
						key={group.title}
						{...{ group, car, vehicle, parts, tuning, units, onOpenPart }}
						onChange={(kind, value) => change({ ...tuning, [kind]: value })}
					/>
				))}
				{!sameTuning(tuning, STOCK_TUNING) && (
					<SkewButton onClick={() => change(STOCK_TUNING)}>Voltar tudo ao original</SkewButton>
				)}
			</div>
		</>
	);
}

interface GroupProps extends Pick<FineTuneProps, "units" | "onOpenPart"> {
	group: TuneGroup;
	/** Carro de fábrica */
	vehicle: Readonly<VehicleDefinition>;
	/** O mesmo carro, montado com as peças e os ajustes */
	car: VehicleDefinition;
	parts: VehicleParts;
	tuning: Tuning;
	onChange(kind: TuningKind, value: number): void;
}

function Group({ group, vehicle, car, parts, tuning, units, onChange, onOpenPart }: GroupProps) {
	const rows = group.rows.flatMap(([kind, label]) => {
		const range = tuningRange(kind, vehicle);
		return range ? [{ kind, label, range }] : [];
	});
	if (rows.length === 0) return null;
	return (
		<section className="tuning-group">
			<h2>{group.title}</h2>
			<p>{group.hint}</p>
			{rows.map(({ kind, label, range }, i) =>
				isUnlocked(kind, parts) ? (
					<Slider
						key={kind}
						label={label}
						ends={group.ends}
						range={range}
						value={tuning[kind]}
						text={tunedValue(kind, car, units)}
						onChange={(value) => onChange(kind, value)}
					/>
				) : (
					// a mesma peça libera o grupo todo, ou cada eixo a sua
					(i === 0 || tuningNeed(rows[i - 1].kind)!.part !== tuningNeed(kind)!.part) && (
						<Locked key={kind} kind={kind} onOpenPart={onOpenPart} />
					)
				),
			)}
		</section>
	);
}

function Locked({ kind, onOpenPart }: { kind: TuningKind; onOpenPart(kind: PartKind): void }) {
	const { part, level } = tuningNeed(kind)!;
	return (
		<div className="tuning-locked">
			<svg viewBox="0 0 16 18" aria-hidden>
				<path d="M4 8V5a4 4 0 0 1 8 0v3M2 8h12v9H2z" />
			</svg>
			<span>
				Peça necessária: {PARTS[part].name} ({LEVEL_NAMES[level]})
			</span>
			<SkewButton onClick={() => onOpenPart(part)}>Ver peça</SkewButton>
		</div>
	);
}

interface SliderProps {
	label: string;
	ends: readonly [string, string];
	range: readonly [number, number];
	value: number;
	/** O valor no carro, com unidade */
	text: string;
	onChange(value: number): void;
}

/** Barra que se enche a partir do valor original; dois cliques voltam a ele */
function Slider({ label, ends, range: [min, max], value, text, onChange }: SliderProps) {
	const place = (at: number) => (at - min) / (max - min);
	const origin = place(0);
	const style = {
		"--start": Math.min(origin, place(value)),
		"--end": Math.max(origin, place(value)),
		"--origin": origin,
	} as CSSProperties;
	return (
		<label className="tuning-slider" style={style}>
			<b>{label}</b>
			<output>{text}</output>
			<small>{ends[0]}</small>
			<input
				type="range"
				data-nav
				min={min}
				max={max}
				step={1}
				value={value}
				aria-valuetext={text}
				onChange={(event) => onChange(event.target.valueAsNumber)}
				onDoubleClick={() => onChange(0)}
			/>
			<small>{ends[1]}</small>
		</label>
	);
}
