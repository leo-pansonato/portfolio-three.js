import { VEHICLE_DEFINITIONS } from "../../../data/vehicles";
import type ProgressStore from "../../../persistence/ProgressStore";
import { keyLabel, resolveKeys } from "../../../settings/keys";
import { Action, SkewButton } from "../controls";
import type { MenuActions } from "../mountMenu";
import ProgressCard from "../ProgressCard";
import { TabProps } from "./TabProps";

interface GameTabProps extends TabProps {
	vehicleId: string;
	progress: ProgressStore;
	actions: MenuActions;
}

/** Primeira tela da pausa: trocar de carro, reposicionar e o progresso */
export default function GameTab({ state, vehicleId, progress, actions }: GameTabProps) {
	return (
		<>
			<h2>Jogo pausado</h2>
			<div className="menu-columns">
				<div>
					<div className="menu-presets" role="group" aria-label="Escolher carro">
						{Object.entries(VEHICLE_DEFINITIONS).map(([id, { name }]) => {
							const current = id === vehicleId;
							return (
								<SkewButton
									key={id}
									className="menu-preset"
									pressed={current}
									onClick={() => (current ? actions.resume() : actions.selectVehicle(id))}
								>
									{name}
									<small>{current ? "Em uso" : "Trocar para este carro"}</small>
								</SkewButton>
							);
						})}
					</div>
					<div className="menu-rows">
						<Action
							label="Reposicionar carro"
							hint={`Volta ao último ponto seguro da pista. Tecla ${keyLabel(resolveKeys(state.keys).resetVehicle[0] ?? "—")}`}
							button="Reposicionar"
							onClick={actions.resetVehicle}
						/>
					</div>
				</div>
				<ProgressCard progress={progress} units={state.units} />
			</div>
		</>
	);
}
