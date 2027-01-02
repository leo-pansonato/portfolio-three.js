import { BIOMES, JOURNEY_NAME, LANDSCAPE_IDS } from "../../../data/biomes/biomes";
import { TRAFFIC_LEVEL_IDS, TRAFFIC_LEVELS } from "../../../data/traffic/trafficCars";
import { GARAGE, MAX_ROAD_SEED, PlaceId, TRACKS } from "../../../data/world/tracks";
import { RUN_MODE_IDS, RUN_MODES } from "../../../game/scoring/rules";
import type ProgressStore from "../../../persistence/ProgressStore";
import { useControlName } from "../../prompts/Prompt";
import { Action, Choice } from "../controls";
import type { MenuActions } from "../mountMenu";
import ProgressCard from "../ProgressCard";
import { TabProps } from "./TabProps";

interface GameTabProps extends TabProps {
	place: PlaceId;
	progress: ProgressStore;
	actions: MenuActions;
}

/** Primeira tela da pausa: voltar à garagem, mudar a pista em uso, reposicionar e o progresso */
export default function GameTab({ settings, state, place, progress, actions }: GameTabProps) {
	const { trackId, traffic, landscape, scoring, roadSeed } = state.game;
	const resetName = useControlName()("resetVehicle");
	return (
		<>
			<h2>Jogo pausado</h2>
			<div className="menu-columns">
				<div className="menu-rows">
					{place !== GARAGE && (
						<Action
							label="Garagem"
							hint="Trocar de carro ou de pista, comprar, vender e fazer melhorias"
							button="Ir para a garagem"
							onClick={actions.goToGarage}
						/>
					)}
					<Choice
						label="Paisagem"
						hint="Na viagem, uma vira a outra. Muda quando você voltar ao jogo"
						value={landscape}
						options={LANDSCAPE_IDS.map((id) => ({
							value: id,
							label: id === "jornada" ? JOURNEY_NAME : BIOMES[id].name,
						}))}
						onChange={(landscape) => settings.set("game", { landscape })}
					/>
					{trackId === "rodovia" && (
						<Choice
							label="Trânsito"
							hint="Quantos carros há na rodovia"
							value={traffic}
							options={TRAFFIC_LEVEL_IDS.map((id) => ({ value: id, label: TRAFFIC_LEVELS[id].name }))}
							onChange={(traffic) => settings.set("game", { traffic })}
						/>
					)}
					<Choice
						label="Corrida de pontos"
						hint="Começa acima de 120 km/h. Passar perto dos carros vale mais"
						value={scoring}
						options={[
							{ value: "off", label: "Desligada" },
							...RUN_MODE_IDS.map((id) => ({ value: id, label: RUN_MODES[id].name })),
						]}
						onChange={(scoring) => settings.set("game", { scoring })}
					/>
					<Action
						label={`${TRACKS[trackId].name.split(" ")[0]} nº ${roadSeed}`}
						hint="Cada número tem curvas e relevo próprios. Muda quando você voltar ao jogo"
						button="Sortear outra"
						onClick={() =>
							settings.set("game", { roadSeed: 1 + Math.floor(Math.random() * MAX_ROAD_SEED) })
						}
					/>
					{place !== GARAGE && (
						<Action
							label="Reposicionar carro"
							hint={`Volta ao último ponto seguro da pista${resetName ? `. Atalho: ${resetName}` : ""}`}
							button="Reposicionar"
							onClick={actions.resetVehicle}
						/>
					)}
				</div>
				<ProgressCard progress={progress} units={state.units} mode={scoring} />
			</div>
		</>
	);
}
