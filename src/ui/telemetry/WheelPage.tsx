import { FC } from "react";

import type { VehicleDefinition } from "../../data/vehicles/types";
import type { WheelTelemetry } from "../../vehicle/VehicleTelemetry";
import { Field, useReadout } from "./readouts";
import type { TelemetrySource } from "./TelemetryFeed";
import { decimal, formatLength, formatQuantity } from "../../settings/units";
import { STANDARD_GRAVITY } from "../../vehicle/VehicleTelemetry";
import { DISC_COLORS, percent, scaleColor, TIRE_COLORS } from "./values";

const WHEEL_NAMES = ["Dianteira esquerda", "Dianteira direita", "Traseira esquerda", "Traseira direita"];

/** Peso sobre a roda: a força da suspensão, na unidade de peso */
const LOAD: WheelField = {
	label: "Peso na roda",
	read: ({ suspensionForce }, { units }) => formatQuantity("weight", suspensionForce / STANDARD_GRAVITY, units),
};

interface WheelField {
	readonly label: string;
	read(wheel: Readonly<WheelTelemetry>, source: Readonly<TelemetrySource>): string;
	alert?(wheel: Readonly<WheelTelemetry>, source: Readonly<TelemetrySource>): boolean;
}

/** Página com um bloco por roda: os mesmos campos e o mesmo desenho nas quatro */
export interface WheelPageSpec {
	readonly fields: readonly WheelField[];
	readonly Drawing: FC<{ index: number }>;
}

export default function WheelPage({ fields, Drawing }: WheelPageSpec) {
	return WHEEL_NAMES.map((name, index) => (
		<div key={name} className="tele-block tele-wheel" data-wheel={index}>
			<div className="tele-wheel__fields">
				{fields.map(({ label, read, alert }) => (
					<Field
						key={label}
						label={label}
						read={(source) => read(source.telemetry.wheels[index], source)}
						alert={alert && ((source) => alert(source.telemetry.wheels[index], source))}
					/>
				))}
			</div>
			<div className="tele-wheel__drawing">
				<span className="tele-label">{name}</span>
				<Drawing index={index} />
			</div>
		</div>
	));
}

/** Altura do pneu preenchida: do ar ambiente ao começo da fumaça (°C) */
const TIRE_RANGE = [20, 200] as const;

function TireDrawing({ index }: { index: number }) {
	const ref = useReadout<SVGRectElement>((fill, { telemetry }) => {
		const { surfaceTemperature } = telemetry.wheels[index];
		const level = (surfaceTemperature - TIRE_RANGE[0]) / (TIRE_RANGE[1] - TIRE_RANGE[0]);
		fill.style.transform = `scaleY(${Math.min(1, Math.max(0.04, level))})`;
		fill.style.fill = scaleColor(TIRE_COLORS, surfaceTemperature);
	});
	return (
		<svg viewBox="0 0 60 110" className="tele-tire">
			<clipPath id={`tele-tire-${index}`}>
				<rect x="4" y="4" width="52" height="102" rx="13" />
			</clipPath>
			<g clipPath={`url(#tele-tire-${index})`}>
				<rect ref={ref} className="tele-tire__fill" x="4" y="4" width="52" height="102" />
			</g>
			<rect x="4" y="4" width="52" height="102" rx="13" />
		</svg>
	);
}

/** Círculo de aderência: a borda é a maior força que o pneu dá com a carga do momento */
function GripDrawing({ index }: { index: number }) {
	const ref = useReadout<SVGCircleElement>((dot, { telemetry, definition }) => {
		const wheel = telemetry.wheels[index];
		const { longitudinal, lateral } = definition.tire;
		const load = Math.max(1, wheel.suspensionForce);
		let x = wheel.lateralForce / (load * lateral.peakFriction);
		let y = -wheel.longitudinalForce / (load * longitudinal.peakFriction);
		const length = Math.hypot(x, y);
		if (length > 1) {
			x /= length;
			y /= length;
		}
		dot.setAttribute("cx", (x * 46).toFixed(1));
		dot.setAttribute("cy", (y * 46).toFixed(1));
		dot.toggleAttribute("data-alert", wheel.normalizedSlip > 1);
	});
	return (
		<svg viewBox="-55 -55 110 110" className="tele-grip">
			<circle r="46" />
			<path d="M-46 0H46M0-46V46" />
			<circle ref={ref} className="tele-dot" r="7" />
		</svg>
	);
}

/** Fim de curso da suspensão desta roda (m) */
function maxCompression({ suspension }: VehicleDefinition, index: number): number {
	return suspension.maxCompression - suspension.axles[index < 2 ? "front" : "rear"].drop;
}

/** Altura do trecho que encolhe no desenho da mola */
const SPRING_LENGTH = 62;

/** Mola que encolhe com a compressão e a barra do curso, da roda solta ao batente */
function SuspensionDrawing({ index }: { index: number }) {
	const spring = useReadout<SVGSVGElement>((svg, { telemetry, definition }) => {
		const used = telemetry.wheels[index].compression / maxCompression(definition, index);
		const length = 1 - 0.45 * Math.min(1, Math.max(0, used));
		(svg.children[1] as SVGElement).style.transform = `scaleY(${length})`;
		(svg.children[2] as SVGElement).style.transform = `translateY(${SPRING_LENGTH * (length - 1)}px)`;
	});
	const bar = useReadout<HTMLElement>((fill, { telemetry, definition }) => {
		const used = telemetry.wheels[index].compression / maxCompression(definition, index);
		fill.style.transform = `scaleY(${Math.min(1, Math.max(0, used))})`;
	});
	return (
		<div className="tele-suspension">
			<svg ref={spring} viewBox="0 0 40 116">
				<path d="M20 3a10 10 0 0 1 10 10v9H10v-9A10 10 0 0 1 20 3ZM20 10v6" />
				<path
					className="tele-suspension__spring"
					d="M10 39 30 30M10 51 30 42M10 63 30 54M10 75 30 66M10 86 30 78"
				/>
				<path d="M20 113a10 10 0 0 1-10-10v-9h20v9a10 10 0 0 1-10 10ZM20 100v6" />
			</svg>
			<i className="tele-bar">
				<i ref={bar} />
			</i>
		</div>
	);
}

function DiscDrawing({ index }: { index: number }) {
	const ref = useReadout<SVGCircleElement>((disc, { telemetry }) => {
		disc.style.stroke = scaleColor(DISC_COLORS, telemetry.wheels[index].brakeTemperature);
	});
	return (
		<svg viewBox="-55 -55 110 110" className="tele-disc">
			<circle ref={ref} className="tele-disc__face" r="34" />
			<circle r="46" />
			<circle r="22" />
			<circle r="5" />
		</svg>
	);
}

export const TIRES_PAGE: WheelPageSpec = {
	fields: [
		{
			label: "Temperatura",
			read: (wheel, { units }) => formatQuantity("temperature", wheel.surfaceTemperature, units),
			alert: (wheel) => wheel.vaporPower > 0,
		},
		{
			label: "Velocidade",
			read: (wheel, { definition, units }) =>
				formatQuantity("speed", wheel.angularVelocity * definition.physics.wheelRadius, units),
		},
		LOAD,
	],
	Drawing: TireDrawing,
};

export const GRIP_PAGE: WheelPageSpec = {
	fields: [
		{
			label: "Aderência usada",
			read: (wheel) => percent(wheel.normalizedSlip),
			alert: (wheel) => wheel.normalizedSlip > 1,
		},
		{ label: "Patinação", read: (wheel) => percent(wheel.slipRatio) },
		{ label: "Desvio lateral", read: (wheel) => `${decimal((wheel.slipAngle * 180) / Math.PI, 1)}°` },
	],
	Drawing: GripDrawing,
};

export const SUSPENSION_PAGE: WheelPageSpec = {
	fields: [
		{
			label: "Compressão",
			read: (wheel, { units }) => formatLength("travel", wheel.compression, units),
			alert: (wheel, { definition: { physics, suspension } }) =>
				wheel.suspensionLength <
				physics.suspensionRestLength - suspension.maxCompression + suspension.bumpStopLength,
		},
		LOAD,
		{ label: "Contato", read: (wheel) => (wheel.inContact ? "No chão" : "No ar") },
	],
	Drawing: SuspensionDrawing,
};

export const BRAKES_PAGE: WheelPageSpec = {
	fields: [
		{
			label: "Temperatura",
			read: (wheel, { units }) => formatQuantity("temperature", wheel.brakeTemperature, units),
			alert: (wheel) => wheel.brakeEfficiency < 1,
		},
		{ label: "Calor gerado", read: (wheel) => `${decimal(wheel.brakePower / 1000)}\u00a0kW` },
		{ label: "Eficiência", read: (wheel) => percent(wheel.brakeEfficiency) },
	],
	Drawing: DiscDrawing,
};
