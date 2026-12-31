import { REVERSE_GEAR } from "../../vehicle/VehicleState";
import { TRANSMISSION_NAMES } from "../format";
import { Block, FieldProps, useReadout } from "./readouts";
import { decimal, formatLength, formatQuantity } from "../../settings/units";
import { percent } from "./values";

const DEGREES = 180 / Math.PI;
const RPM_TO_RADIANS = Math.PI / 30;
/** Aceleração na borda do círculo (g) */
const G_RANGE = 1.5;

const onOff = (on: boolean) => (on ? "Ligado" : "Desligado");

const ENGINE: readonly FieldProps[] = [
	{
		label: "Potência",
		read: ({ telemetry, units }) =>
			formatQuantity("power", telemetry.engineTorque * telemetry.engineRpm * RPM_TO_RADIANS, units),
	},
	{ label: "Torque", read: ({ telemetry, units }) => formatQuantity("torque", telemetry.engineTorque, units) },
	{ label: "Esforço do motor", read: ({ telemetry }) => percent(telemetry.engineLoad) },
];

const DRIVETRAIN: readonly FieldProps[] = [
	{
		label: "Rotação",
		read: ({ telemetry }) => `${decimal(telemetry.engineRpm)}\u00a0rpm`,
		alert: ({ telemetry }) => telemetry.revLimiterActive,
	},
	{
		label: "Embreagem",
		read: ({ telemetry }) => (telemetry.clutchLocked ? "Acoplada" : "Patinando"),
	},
	{
		label: "Marcha",
		large: true,
		read: ({ telemetry: { gear } }) => (gear === REVERSE_GEAR ? "R" : gear === 0 ? "N" : String(gear)),
	},
];

const CONTROLS: readonly FieldProps[] = [
	{ label: "Acelerador", read: ({ input }) => percent(input.throttle) },
	{ label: "Freio", read: ({ telemetry }) => percent(telemetry.brake) },
	{ label: "Freio de mão", read: ({ input }) => (input.handbrake ? "Puxado" : "Solto") },
	{
		label: "Velocidade",
		large: true,
		read: ({ telemetry, units }) => formatQuantity("speed", Math.abs(telemetry.forwardSpeed), units),
	},
];

export function GeneralPage() {
	return (
		<>
			<section className="tele-column">
				<Block fields={ENGINE} />
				<Block fields={DRIVETRAIN} />
			</section>
			<section className="tele-column" data-side="right">
				<div className="tele-block">
					<span className="tele-label">Volante</span>
					<SteeringArc />
				</div>
				<Block fields={CONTROLS} />
			</section>
		</>
	);
}

/** Arco do volante: a parte magenta cresce do meio para o lado virado, até o fim do curso */
function SteeringArc() {
	const ref = useReadout<SVGPathElement>((arc, { telemetry, definition }) => {
		// positivo à esquerda; o arco corre da esquerda para a direita
		const turn = Math.max(-1, Math.min(1, -telemetry.steeringAngle / definition.configs.maxSteerVal));
		arc.setAttribute("stroke-dasharray", `${(0.5 * Math.abs(turn) + 0.012).toFixed(3)} 2`);
		arc.setAttribute("stroke-dashoffset", (-0.5 - 0.5 * Math.min(0, turn) + 0.006).toFixed(3));
	});
	const path = "M -40 28 A 49 49 0 1 1 40 28";
	return (
		<svg viewBox="-62 -62 124 100" className="tele-steering">
			<path d={path} />
			<path ref={ref} className="tele-steering__turn" pathLength="1" d={path} />
		</svg>
	);
}

const MOTION: readonly FieldProps[] = [
	{ label: "Frente e trás", read: ({ telemetry }) => `${decimal(telemetry.longitudinalAccelerationG, 2)}\u00a0g` },
	{ label: "Laterais", read: ({ telemetry }) => `${decimal(telemetry.lateralAccelerationG, 2)}\u00a0g` },
];

const ROTATION: readonly FieldProps[] = [
	{ label: "Giro do carro", read: ({ telemetry }) => `${decimal(telemetry.yawRate * DEGREES)}\u00a0°/s` },
	{
		label: "Derrapagem",
		read: ({ telemetry: { speed, lateralSpeed, forwardSpeed } }) =>
			`${decimal(speed > 1 ? Math.atan2(lateralSpeed, Math.abs(forwardSpeed)) * DEGREES : 0, 1)}°`,
	},
];

const PLACE: readonly FieldProps[] = [
	{
		label: "Velocidade",
		large: true,
		read: ({ telemetry, units }) => formatQuantity("speed", Math.abs(telemetry.forwardSpeed), units),
	},
	{
		label: "Posição",
		wide: true,
		read: ({ position, units }) =>
			`${formatLength("place", position.x, units)} · ${formatLength("place", position.z, units)}`,
	},
	{ label: "Altura", read: ({ position, units }) => formatLength("place", position.y, units) },
];

export function BodyPage() {
	return (
		<>
			<section className="tele-column">
				<Block fields={MOTION} />
				<Block fields={ROTATION} />
			</section>
			<section className="tele-column" data-side="right">
				<div className="tele-block">
					<span className="tele-label">Aceleração</span>
					<GCircle />
				</div>
				<Block fields={PLACE} />
			</section>
		</>
	);
}

/** Aceleração do carro vista de cima: para cima ganha velocidade, para os lados faz curva. Anéis a cada 0,5 g. */
function GCircle() {
	const ref = useReadout<SVGCircleElement>((dot, { telemetry }) => {
		const { longitudinalAccelerationG, lateralAccelerationG } = telemetry;
		const scale = 48 / Math.max(G_RANGE, Math.hypot(longitudinalAccelerationG, lateralAccelerationG));
		dot.setAttribute("cx", (lateralAccelerationG * scale).toFixed(1));
		dot.setAttribute("cy", (-longitudinalAccelerationG * scale).toFixed(1));
	});
	return (
		<svg viewBox="-55 -55 110 110" className="tele-grip tele-grip--large">
			<circle r="48" />
			<circle r="32" />
			<circle r="16" />
			<path d="M-48 0H48M0-48V48" />
			<circle ref={ref} className="tele-dot" r="6" />
		</svg>
	);
}

const SAFETY: readonly FieldProps[] = [
	{
		label: "Controle de estabilidade",
		wide: true,
		read: ({ assists }) => {
			if (assists.stabilityActive) return "Agindo";
			const level = assists.settings.stability;
			return level === "sport" ? "Esportivo" : onOff(level === "normal");
		},
		alert: ({ assists }) => assists.stabilityActive,
	},
	{
		label: "Controle de tração",
		wide: true,
		read: ({ assists }) => (assists.tractionActive ? "Agindo" : onOff(assists.settings.traction)),
		alert: ({ assists }) => assists.tractionActive,
	},
	{
		label: "Freios ABS",
		wide: true,
		read: ({ assists }) => (assists.absActive ? "Agindo" : onOff(assists.settings.abs)),
		alert: ({ assists }) => assists.absActive,
	},
];

const DRIVING: readonly FieldProps[] = [
	{ label: "Câmbio", wide: true, read: ({ settings }) => TRANSMISSION_NAMES[settings.transmission] },
	{ label: "Assistência de drift", wide: true, read: ({ assists }) => onOff(assists.settings.counterSteer) },
	{ label: "Assistência de direção", wide: true, read: ({ assists }) => onOff(assists.settings.steering) },
];

export function AssistsPage() {
	return (
		<>
			<section className="tele-column">
				<Block fields={SAFETY} />
			</section>
			<section className="tele-column" data-side="right">
				<Block fields={DRIVING} />
			</section>
		</>
	);
}
