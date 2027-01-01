import { PART_LEVELS, PartKind, PartLevel, VehicleParts } from "../../../data/vehicles/parts";
import type { Tuning } from "../../../data/vehicles/tuning";
import { ownsPart, PART_PRICES } from "../../../game/economy/workshop";
import type { CarProgress } from "../../../game/progress/progress";
import { SkewButton } from "../../menu/controls";
import CarClass from "../../menu/garage/CarClass";
import { price } from "../../menu/garage/labels";
import type { MenuActions } from "../../menu/mountMenu";
import { LEVEL_NAMES, PARTS } from "./partTexts";
import Tile from "./Tile";

interface PartLevelsProps {
	kinds: readonly PartKind[];
	/** Peça aberta */
	kind: PartKind;
	onKind(kind: PartKind): void;
	car: CarProgress;
	/** Peças escolhidas, instaladas ou não */
	parts: VehicleParts;
	tuning: Tuning;
	vehicleId: string;
	actions: MenuActions;
	onChange(parts: VehicleParts): void;
}

/** As peças de uma categoria e os quatro níveis da que está aberta, com a classe que cada um dá ao carro */
export default function PartLevels(props: PartLevelsProps) {
	const { kinds, kind, onKind, car, parts, tuning, vehicleId, actions, onChange } = props;
	const note = (level: PartLevel) => {
		if (car.installed[kind] === level) return "Instalado";
		if (level === 0) return "De fábrica";
		return ownsPart(car, kind, level) ? "Comprado" : `${price(PART_PRICES[kind][level - 1])} créditos`;
	};
	return (
		<>
			{kinds.length > 1 && (
				<div className="tuning-parts" role="group" aria-label="Peças">
					{kinds.map((other) => (
						<SkewButton key={other} pressed={other === kind} onClick={() => onKind(other)}>
							{PARTS[other].name}
						</SkewButton>
					))}
				</div>
			)}
			<p className="tuning-hint">{PARTS[kind].hint}</p>
			<div className="tuning-tiles" role="group" aria-label={`${PARTS[kind].name}: nível`}>
				{PART_LEVELS.map((level) => (
					<Tile
						key={level}
						title={LEVEL_NAMES[level]}
						note={note(level)}
						pressed={parts[kind] === level}
						onClick={() => onChange({ ...parts, [kind]: level })}
					>
						<CarClass
							actions={actions}
							vehicleId={vehicleId}
							parts={{ ...parts, [kind]: level }}
							tuning={tuning}
						/>
					</Tile>
				))}
			</div>
		</>
	);
}
