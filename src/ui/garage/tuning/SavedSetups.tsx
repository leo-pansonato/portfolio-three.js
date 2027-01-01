import { activeTuning, STOCK_TUNING, Tuning, TUNING_KINDS } from "../../../data/vehicles/tuning";
import { selectSetup } from "../../../game/economy/workshop";
import type { CarProgress } from "../../../game/progress/progress";
import type { MenuActions } from "../../menu/mountMenu";
import Tile from "./Tile";

interface SavedSetupsProps {
	car: CarProgress;
	vehicleId: string;
	actions: MenuActions;
}

/** Os três ajustes guardados do carro: o escolhido passa a valer, e é nele que o ajuste fino mexe */
export default function SavedSetups({ car, vehicleId, actions }: SavedSetupsProps) {
	return (
		<>
			<p className="tuning-hint">
				O ajuste escolhido entra em uso na hora, e as mudanças do ajuste fino ficam nele.
			</p>
			<div className="tuning-tiles" role="group" aria-label="Ajustes guardados">
				{car.setups.map((tuning, i) => {
					const active = countChanges(activeTuning(tuning, car.installed));
					const waiting = countChanges(tuning) - active;
					return (
						<Tile
							key={i}
							title={`Ajuste ${i + 1}`}
							note={describe(active, waiting)}
							pressed={i === car.setup}
							onClick={() => void actions.trade((progress) => selectSetup(progress, vehicleId, i))}
						/>
					);
				})}
			</div>
		</>
	);
}

function countChanges(tuning: Tuning): number {
	return TUNING_KINDS.filter((kind) => tuning[kind] !== STOCK_TUNING[kind]).length;
}

/** @param waiting mudanças guardadas que só valem quando o carro tiver a peça */
function describe(active: number, waiting: number): string {
	const changes = active === 0 ? "Original" : active === 1 ? "1 mudança" : `${active} mudanças`;
	return waiting === 0 ? changes : `${changes}, ${waiting} sem a peça`;
}
