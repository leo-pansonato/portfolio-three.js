import { useSyncExternalStore } from "react";

import { BIOMES, JOURNEY_NAME, LANDSCAPE_IDS } from "../../../data/biomes/biomes";
import { VEHICLE_DEFINITIONS } from "../../../data/vehicles";
import { TRAFFIC_LEVEL_IDS, TRAFFIC_LEVELS } from "../../../data/traffic/trafficCars";
import { GARAGE, isEndless, PlaceId, TRACK_IDS, TRACKS } from "../../../data/world/tracks";
import { canDrive } from "../../../game/economy/dealership";
import { buildOf, carOf } from "../../../game/progress/progress";
import { RUN_MODE_IDS, RUN_MODES } from "../../../game/scoring/rules";
import type ProgressStore from "../../../persistence/ProgressStore";
import { useControlName } from "../../prompts/Prompt";
import { Action, Choice, SkewButton } from "../controls";
import CarClass from "../garage/CarClass";
import { carNote } from "../garage/labels";
import type { MenuActions } from "../mountMenu";
import ProgressCard from "../ProgressCard";
import { TabProps } from "./TabProps";

interface GameTabProps extends TabProps {
	vehicleId: string;
	place: PlaceId;
	progress: ProgressStore;
	actions: MenuActions;
	/** Abre um carro à venda na garagem */
	onViewCar(vehicleId: string): void;
}

/** Primeira tela da pausa: trocar de carro e de pista, reposicionar e o progresso */
export default function GameTab({ settings, state, vehicleId, place, progress, actions, onViewCar }: GameTabProps) {
	const { progress: saved } = useSyncExternalStore(progress.subscribe, progress.getState);
	const resetName = useControlName()("resetVehicle");
	const pickCar = (id: string) => {
		// na garagem, a câmera pode estar noutra vaga
		if (id === vehicleId && place !== GARAGE) actions.resume();
		else if (canDrive(saved, id)) actions.selectVehicle(id);
		else onViewCar(id);
	};
	return (
		<>
			<h2>Jogo pausado</h2>
			<div className="menu-columns">
				<div>
					<div className="menu-presets" role="group" aria-label="Escolher carro">
						{Object.entries(VEHICLE_DEFINITIONS).map(([id, { name }]) => (
							<SkewButton
								key={id}
								className="menu-preset"
								pressed={id === vehicleId}
								onClick={() => pickCar(id)}
							>
								{name}
								<small>{carNote(saved, id, vehicleId)}</small>
								<CarClass actions={actions} vehicleId={id} {...buildOf(carOf(saved, id))} />
							</SkewButton>
						))}
					</div>
					<h3 id="menu-tracks">Onde dirigir</h3>
					<div className="menu-presets menu-presets--grid" role="group" aria-labelledby="menu-tracks">
						{TRACK_IDS.map((id) => {
							const current = id === place;
							return (
								<SkewButton
									key={id}
									className="menu-preset"
									pressed={current}
									onClick={() => (current ? actions.resume() : actions.selectTrack(id))}
								>
									{TRACKS[id].name}
									<small>{current ? "Você está aqui" : TRACKS[id].hint}</small>
								</SkewButton>
							);
						})}
					</div>
					<div className="menu-rows">
						{place !== GARAGE && (
							<Action
								label="Garagem"
								hint="Seus carros de perto, antes de escolher com qual sair"
								button="Ir para a garagem"
								onClick={actions.goToGarage}
							/>
						)}
						{state.game.trackId === "rodovia" && (
							<Choice
								label="Trânsito"
								hint="Quantos carros há na rodovia"
								value={state.game.traffic}
								options={TRAFFIC_LEVEL_IDS.map((id) => ({ value: id, label: TRAFFIC_LEVELS[id].name }))}
								onChange={(traffic) => settings.set("game", { traffic })}
							/>
						)}
						{isEndless(state.game.trackId) && (
							<Choice
								label="Paisagem"
								hint="Na viagem, uma vira a outra a cada poucos quilômetros"
								value={state.game.landscape}
								options={LANDSCAPE_IDS.map((id) => ({
									value: id,
									label: id === "jornada" ? JOURNEY_NAME : BIOMES[id].name,
								}))}
								onChange={actions.selectLandscape}
							/>
						)}
						{isEndless(state.game.trackId) && (
							<Choice
								label="Corrida de pontos"
								hint="Começa acima de 120 km/h. Passar perto dos carros vale mais"
								value={state.game.scoring}
								options={[
									{ value: "off", label: "Desligada" },
									...RUN_MODE_IDS.map((id) => ({ value: id, label: RUN_MODES[id].name })),
								]}
								onChange={(scoring) => settings.set("game", { scoring })}
							/>
						)}
						{isEndless(state.game.trackId) && (
							<Action
								label={`${TRACKS[state.game.trackId].name.split(" ")[0]} nº ${state.game.roadSeed}`}
								hint="Curvas e relevo próprios. O mesmo número é sempre a mesma estrada"
								button="Sortear outra"
								onClick={actions.newRoad}
							/>
						)}
						<Action
							label="Reposicionar carro"
							hint={`Volta ao último ponto seguro da pista${resetName ? `. Atalho: ${resetName}` : ""}`}
							button="Reposicionar"
							onClick={actions.resetVehicle}
						/>
					</div>
				</div>
				<ProgressCard progress={progress} units={state.units} mode={state.game.scoring} />
			</div>
		</>
	);
}
