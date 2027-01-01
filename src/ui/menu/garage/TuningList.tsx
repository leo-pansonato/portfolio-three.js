import { STOCK_TUNING, Tuning, TUNING_KINDS, TUNING_RANGES, TuningKind } from "../../../data/vehicles/tuning";
import type { VehicleDefinition } from "../../../data/vehicles/types";
import type { CarProgress } from "../../../game/progress/progress";
import { Range, SkewButton } from "../controls";

const signed = (value: number, unit: string) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value)}${unit}`;
const percent = (value: number) => signed(value, "%");

const ROWS: Readonly<Record<TuningKind, { label: string; hint: string }>> = {
	finalDrive: { label: "Encurtar marchas", hint: "Mais curtas dão mais força; mais longas correm mais" },
	rideHeight: { label: "Altura", hint: "Mais baixo inclina menos; mais alto vai melhor na terra" },
	frontBar: { label: "Barra dianteira", hint: "Macia entra melhor na curva; firme é mais estável" },
	rearBar: { label: "Barra traseira", hint: "Firme ajuda a girar; macia segura a traseira" },
	brakeBalance: { label: "Freio na frente", hint: "Mais na frente freia reto; mais atrás ajuda a girar" },
	brakeForce: { label: "Força do freio", hint: "Menos força evita travar as rodas sem ABS" },
};

interface TuningListProps {
	car: CarProgress;
	/** Carro de fábrica */
	vehicle: Readonly<VehicleDefinition>;
	/** Ajustes escolhidos, aplicados ou não */
	tuning: Tuning;
	onChange(tuning: Tuning): void;
	/** Passa a usar outro dos ajustes guardados */
	onSelect(setup: number): void;
}

/** Ajustes grátis do carro, com três configurações guardadas */
export default function TuningList({ car, vehicle, tuning, onChange, onSelect }: TuningListProps) {
	const { front, rear } = vehicle.configs.brakeTorque;
	const format: Readonly<Record<TuningKind, (value: number) => string>> = {
		finalDrive: percent,
		rideHeight: (value) => signed(value, "\u00a0mm"),
		frontBar: percent,
		rearBar: percent,
		brakeBalance: (value) => `${Math.round((100 * front) / (front + rear)) + value}%`,
		brakeForce: percent,
	};
	return (
		<>
			<div className="menu-presets menu-presets--slim" role="group" aria-label="Ajustes guardados">
				{car.setups.map((_, i) => (
					<SkewButton key={i} className="menu-preset" pressed={i === car.setup} onClick={() => onSelect(i)}>
						{`Ajuste ${i + 1}`}
					</SkewButton>
				))}
				<SkewButton className="menu-preset" onClick={() => onChange(STOCK_TUNING)}>
					Original
				</SkewButton>
			</div>
			<div className="menu-rows menu-rows--compact menu-tuning">
				{TUNING_KINDS.map((kind) => (
					<Range
						key={kind}
						{...ROWS[kind]}
						min={TUNING_RANGES[kind][0]}
						max={TUNING_RANGES[kind][1]}
						step={1}
						value={tuning[kind]}
						format={format[kind]}
						onChange={(value) => onChange({ ...tuning, [kind]: value })}
					/>
				))}
			</div>
		</>
	);
}
