import { useEffect, useState, useSyncExternalStore } from "react";

import type { VehicleDefinition } from "../../../data/vehicles";
import { PART_KINDS, PART_LEVELS, PartKind, sameParts, uniformParts, VehicleParts } from "../../../data/vehicles/parts";
import { costOf, ownsPart, PART_PRICES } from "../../../game/economy/workshop";
import type { VehicleFigures } from "../../../game/garage/figures";
import { carOf } from "../../../game/progress/progress";
import type ProgressStore from "../../../persistence/ProgressStore";
import { decimal, formatLength, formatQuantity, UnitSettings } from "../../../settings/units";
import { Choice, SkewButton } from "../controls";
import { focusContinue } from "../focusNavigation";
import type { MenuActions } from "../mountMenu";

const LEVEL_NAMES = ["Original", "Rua", "Esportivo", "Corrida"];
const LEVELS = PART_LEVELS.map((level) => ({ value: String(level), label: LEVEL_NAMES[level] }));

const PARTS: Readonly<Record<PartKind, { label: string; hint: string }>> = {
	tires: { label: "Pneus", hint: "Mais aderência. Os de corrida escorregam na areia" },
	engine: { label: "Motor", hint: "Mais potência e velocidade máxima" },
	transmission: { label: "Câmbio", hint: "Trocas de marcha mais rápidas" },
	brakes: { label: "Freios", hint: "Aguentam mais freadas seguidas" },
	suspension: { label: "Suspensão", hint: "Mais firme e mais baixa" },
	weight: { label: "Redução de peso", hint: "Acelera, freia e faz curvas melhor" },
	aerodynamics: { label: "Aerodinâmica", hint: "Mais firme em alta velocidade, menos velocidade máxima" },
};

const seconds = (value: number) => `${decimal(value, 1)}\u00a0s`;

const FIGURES: readonly {
	name: keyof VehicleFigures;
	label(units: UnitSettings): string;
	format(value: number, units: UnitSettings): string;
	/** Para onde o número anda quando o carro melhora */
	better: 1 | -1;
}[] = [
	{ name: "power", label: () => "Potência", format: (w, units) => formatQuantity("power", w, units), better: 1 },
	{ name: "mass", label: () => "Peso", format: (kg, units) => formatQuantity("weight", kg, units), better: -1 },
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
];

/** Mudança menor que isso não conta como ganho nem perda */
const NOTICEABLE = 0.02;
/** Espera o jogador parar de trocar de peça antes de medir (ms) */
const MEASURE_DELAY = 150;

function speed(kmh: number, units: UnitSettings, withLabel = true): string {
	const text = formatQuantity("speed", kmh / 3.6, units);
	return withLabel ? text : text.split("\u00a0")[0];
}

const price = (credits: number) => credits.toLocaleString("pt-BR");

interface WorkshopTabProps {
	vehicleId: string;
	vehicle: Readonly<VehicleDefinition>;
	units: UnitSettings;
	progress: ProgressStore;
	actions: MenuActions;
}

/** Oficina do carro em uso: escolher as peças, ver o efeito e só então pagar */
export default function WorkshopTab({ vehicleId, vehicle, units, progress: store, actions }: WorkshopTabProps) {
	const { progress, status } = useSyncExternalStore(store.subscribe, store.getState);
	const car = carOf(progress, vehicleId);
	/** Peças escolhidas e ainda não instaladas; null enquanto o jogador não mexe */
	const [plan, setPlan] = useState<VehicleParts | null>(null);
	const parts = plan ?? car.installed;
	const changed = !sameParts(parts, car.installed);
	const cost = costOf(car, parts);
	const missing = cost - progress.credits;
	const clearPlan = () => {
		focusContinue();
		setPlan(null);
	};
	const now = useFigures(actions, vehicleId, car.installed);
	const next = useFigures(actions, vehicleId, parts);

	return (
		<>
			<h2>Oficina do {vehicle.name}</h2>
			<p className="menu-lead">Compare antes de pagar. A peça fica neste carro, e trocar é grátis.</p>
			<div className="menu-columns">
				<div>
					<div className="menu-presets" role="group" aria-label="Todas as peças no mesmo nível">
						{PART_LEVELS.map((level) => (
							<SkewButton
								key={level}
								className="menu-preset"
								pressed={PART_KINDS.every((kind) => parts[kind] === level)}
								onClick={() => setPlan(uniformParts(level))}
							>
								{LEVEL_NAMES[level]}
							</SkewButton>
						))}
					</div>
					<div className="menu-rows menu-rows--compact">
						{PART_KINDS.map((kind) => {
							const level = parts[kind];
							let note = "Comprada";
							if (level === car.installed[kind]) note = "Instalada";
							else if (level === 0) note = "De fábrica";
							else if (!ownsPart(car, kind, level)) note = price(PART_PRICES[kind][level - 1]);
							return (
								<Choice
									key={kind}
									{...PARTS[kind]}
									note={note}
									value={String(level)}
									options={LEVELS}
									onChange={(value) => setPlan({ ...parts, [kind]: Number(value) })}
								/>
							);
						})}
					</div>
				</div>
				<aside className="menu-aside menu-tests">
					<h3>{price(progress.credits)} créditos</h3>
					<p>Ganhe mais nas corridas de pontos: 1 crédito a cada 1.000 pontos.</p>
					<dl className="menu-figures">
						{FIGURES.map(({ name, label, format, better }) => (
							<div key={name}>
								<dt>{label(units)}</dt>
								<dd>{now ? format(now[name], units) : "…"}</dd>
								{changed && (
									<dd data-trend={now && next ? trend(now[name], next[name], better) : undefined}>
										{next ? format(next[name], units) : "…"}
									</dd>
								)}
							</div>
						))}
					</dl>
					{changed && (
						<>
							{missing > 0 ? (
								<p role="status">Faltam {price(missing)} créditos para esta montagem.</p>
							) : (
								<SkewButton
									className="menu-buy"
									onClick={() =>
										void actions.buildCar(vehicleId, parts).then((done) => done && clearPlan())
									}
								>
									{cost > 0 ? `Comprar por ${price(cost)}` : "Instalar"}
								</SkewButton>
							)}
							<SkewButton onClick={clearPlan}>Desfazer</SkewButton>
						</>
					)}
					{status === "falhou" && <p role="status">Não foi possível salvar a compra. Tente novamente.</p>}
				</aside>
			</div>
		</>
	);
}

function trend(now: number, next: number, better: 1 | -1): "better" | "worse" | undefined {
	const change = (better * (next - now)) / now;
	if (Math.abs(change) < NOTICEABLE) return undefined;
	return change > 0 ? "better" : "worse";
}

/** Números medidos desta montagem; null enquanto a medição não termina */
function useFigures(actions: MenuActions, vehicleId: string, parts: VehicleParts): VehicleFigures | null {
	const [measured, setMeasured] = useState<{ parts: VehicleParts; figures: VehicleFigures } | null>(null);
	useEffect(() => {
		let current = true;
		const timer = setTimeout(() => {
			void actions.measure(vehicleId, parts).then((figures) => current && setMeasured({ parts, figures }));
		}, MEASURE_DELAY);
		return () => {
			current = false;
			clearTimeout(timer);
		};
	}, [actions, vehicleId, parts]);
	return measured && sameParts(measured.parts, parts) ? measured.figures : null;
}
