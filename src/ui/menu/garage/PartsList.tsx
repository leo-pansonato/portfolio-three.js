import { PART_KINDS, PART_LEVELS, PartKind, uniformParts, VehicleParts } from "../../../data/vehicles/parts";
import { ownsPart, PART_PRICES } from "../../../game/economy/workshop";
import type { CarProgress } from "../../../game/progress/progress";
import { Choice, SkewButton } from "../controls";
import { price } from "./labels";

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

interface PartsListProps {
	car: CarProgress;
	/** Peças escolhidas, instaladas ou não */
	parts: VehicleParts;
	onChange(parts: VehicleParts): void;
}

/** Nível de cada peça do carro, com o preço do que ainda não foi comprado */
export default function PartsList({ car, parts, onChange }: PartsListProps) {
	return (
		<>
			<div className="menu-presets menu-presets--slim" role="group" aria-label="Todas as peças no mesmo nível">
				{PART_LEVELS.map((level) => (
					<SkewButton
						key={level}
						className="menu-preset"
						pressed={PART_KINDS.every((kind) => parts[kind] === level)}
						onClick={() => onChange(uniformParts(level))}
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
							onChange={(value) => onChange({ ...parts, [kind]: Number(value) })}
						/>
					);
				})}
			</div>
		</>
	);
}
