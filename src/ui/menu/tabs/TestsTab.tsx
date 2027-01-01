import { useSyncExternalStore } from "react";

import { earn } from "../../../game/progress/progress";
import type ProgressStore from "../../../persistence/ProgressStore";
import { Action, Toggle } from "../controls";
import type { MenuActions } from "../mountMenu";
import { TabProps } from "./TabProps";

/** Ganho de teste: paga qualquer peça ou carro (créditos) */
const TEST_CREDITS = 25_000;

interface TestsTabProps extends TabProps {
	progress: ProgressStore;
	actions: MenuActions;
}

/** Atalhos para experimentar o que no jogo demora a acontecer */
export default function TestsTab({ settings, state, progress, actions }: TestsTabProps) {
	const { credits } = useSyncExternalStore(progress.subscribe, progress.getState).progress;
	return (
		<>
			<h2>Testes</h2>
			<p className="menu-lead">Atalhos para experimentar na hora o que demora a acontecer jogando.</p>
			<div className="menu-rows">
				<Action
					label="Créditos"
					hint={`Para gastar na garagem. Saldo: ${credits.toLocaleString("pt-BR")}`}
					button={`Ganhar ${TEST_CREDITS.toLocaleString("pt-BR")}`}
					onClick={() => void actions.trade((progress) => earn(progress, TEST_CREDITS))}
				/>
				<Action
					label="Freios quentes"
					hint="Deixa os discos no limite. Acelere e freie forte para ver as faíscas"
					button="Superaquecer"
					onClick={actions.heatBrakes}
				/>
				<Action
					label="Batidas e arranhados"
					hint="Põe um muro à direita do carro"
					button="Criar muro"
					onClick={actions.placeBarrier}
				/>
				<Action
					label="Queda"
					hint="Solta o carro de 1,5 m de altura, para ver a suspensão"
					button="Soltar o carro"
					onClick={() => actions.stunt("drop")}
				/>
				<Action
					label="Capotamento"
					hint="Joga o carro de lado a 65 km/h. Depois, a tecla R o põe de volta na pista"
					button="Capotar"
					onClick={() => actions.stunt("roll")}
				/>
				<Action
					label="Próxima ponte"
					hint="Leva o carro a 150 m dela, na estrada sem fim ou na rodovia"
					button="Ir até a ponte"
					onClick={() => actions.visit("bridge")}
				/>
				<Action
					label="Próximo túnel"
					hint="Leva o carro a 150 m da entrada"
					button="Ir até o túnel"
					onClick={() => actions.visit("tunnel")}
				/>
				{actions.developer && (
					<>
						<Action
							label="Medição de desempenho"
							hint="Baixa a última medição da telemetria"
							button="Exportar"
							onClick={actions.exportPerformance}
						/>
						<Toggle
							label="Linhas de depuração"
							value={state.tests.debugLines}
							onChange={(debugLines) => settings.set("tests", { debugLines })}
						/>
					</>
				)}
			</div>
		</>
	);
}
