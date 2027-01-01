import ClassBadge from "../../ClassBadge";
import type { VehicleFigures } from "../../../game/garage/figures";
import { nextClass, performanceIndex } from "../../../game/garage/performance";
import { decimal, formatLength, formatQuantity, UnitSettings } from "../../../settings/units";

const seconds = (value: number) => `${decimal(value, 1)}\u00a0s`;

const FIGURES: readonly {
	name: keyof VehicleFigures;
	label(units: UnitSettings): string;
	format(value: number, units: UnitSettings): string;
	/** Para onde o número anda quando o carro melhora; 0 = não é melhor nem pior */
	better: 1 | -1 | 0;
}[] = [
	{ name: "power", label: () => "Potência", format: (w, units) => formatQuantity("power", w, units), better: 1 },
	{
		name: "torque",
		label: () => "Torque",
		format: (torque, units) => formatQuantity("torque", torque, units),
		better: 1,
	},
	{ name: "mass", label: () => "Peso", format: (kg, units) => formatQuantity("weight", kg, units), better: -1 },
	{ name: "frontWeight", label: () => "Peso na frente", format: (share) => `${decimal(100 * share, 1)}%`, better: 0 },
	{
		name: "topSpeed",
		label: () => "Velocidade máxima",
		format: (speed, units) => formatQuantity("speed", speed, units),
		better: 1,
	},
	{ name: "launch", label: (units) => `0 a ${speed(100, units)}`, format: seconds, better: -1 },
	{
		name: "overtake",
		label: (units) => `${speed(80, units, false)} a ${speed(160, units)}`,
		format: seconds,
		better: -1,
	},
	{
		name: "braking",
		label: (units) => `Freada de ${speed(100, units)}`,
		format: (meters, units) => formatLength("place", meters, units),
		better: -1,
	},
	{ name: "cornering", label: () => "Força em curva", format: (g) => `${decimal(g, 2)}\u00a0g`, better: 1 },
	{ name: "roll", label: () => "Inclinação em curva", format: (degrees) => `${decimal(degrees, 1)}°`, better: -1 },
	{
		name: "brakeHeat",
		label: () => "Limite do freio",
		format: (celsius, units) => formatQuantity("temperature", celsius, units),
		better: 1,
	},
	{
		name: "lap",
		label: () => "Volta de teste",
		format: lapTime,
		better: -1,
	},
];

/** Minutos e segundos, arredondados antes de separar: 59,97 s é 1:00,0 */
function lapTime(seconds: number): string {
	const tenths = Math.round(seconds * 10);
	return `${Math.floor(tenths / 600)}:${decimal((tenths % 600) / 10, 1).padStart(4, "0")}`;
}

/** Mudança menor que isso não conta como ganho nem perda */
const NOTICEABLE = 0.02;
function speed(kmh: number, units: UnitSettings, withLabel = true): string {
	const text = formatQuantity("speed", kmh / 3.6, units);
	return withLabel ? text : text.split("\u00a0")[0];
}

interface FiguresProps {
	/** Carro como está; null enquanto é medido */
	now: VehicleFigures | null;
	/** Como fica, ou outro carro; ausente quando não há o que comparar */
	next?: VehicleFigures | null;
	units: UnitSettings;
	/** Só estes números; todos se ausente */
	only?: readonly (keyof VehicleFigures)[];
	/** Nome de cada carro: a tabela fica larga, com a classe de cada um */
	names?: readonly string[];
}

/** Números medidos, lado a lado quando há comparação */
export function Figures({ now, next, units, only, names }: FiguresProps) {
	return (
		<dl className={`menu-figures ${names ? "menu-figures--wide" : ""}`}>
			{names && (
				<>
					<div>
						<dt>Carro</dt>
						<dd>{names[0]}</dd>
						{next !== undefined && <dd>{names[1]}</dd>}
					</div>
					<div>
						<dt>Classe</dt>
						<dd>
							<ClassBadge index={indexOf(now)} />
						</dd>
						{next !== undefined && (
							<dd>
								<ClassBadge index={indexOf(next)} />
							</dd>
						)}
					</div>
				</>
			)}
			{FIGURES.filter(({ name }) => !only || only.includes(name)).map(({ name, label, format, better }) => (
				<div key={name}>
					<dt>{label(units)}</dt>
					<dd>{now ? format(now[name], units) : "…"}</dd>
					{next !== undefined && (
						<dd data-trend={now && next ? trend(now[name], next[name], better) : undefined}>
							{next ? format(next[name], units) : "…"}
						</dd>
					)}
				</div>
			))}
		</dl>
	);
}

const indexOf = (figures: VehicleFigures | null) => figures && performanceIndex(figures.lap);

/** Classe do carro, a que ele passa a ter e quanto falta para a seguinte */
export function ClassSummary({ now, next }: Pick<FiguresProps, "now" | "next">) {
	const shown = next === undefined ? now : next;
	const goal = shown && nextClass(performanceIndex(shown.lap));
	return (
		<div className="menu-class" aria-live="polite">
			<ClassBadge index={indexOf(now)} />
			{next !== undefined && <ClassBadge index={indexOf(next)} />}
			<small>
				{goal &&
					`${goal.missing === 1 ? "Falta 1 ponto" : `Faltam ${goal.missing} pontos`} para a classe ${goal.name}`}
				{"\u00a0"}
			</small>
		</div>
	);
}

function trend(now: number, next: number, better: 1 | -1 | 0): "better" | "worse" | undefined {
	const change = (better * (next - now)) / now;
	if (Math.abs(change) < NOTICEABLE) return undefined;
	return change > 0 ? "better" : "worse";
}
