import { useSyncExternalStore } from "react";

import { VEHICLE_DEFINITIONS } from "../../data/vehicles";
import type { RunMode } from "../../game/scoring/rules";
import type ProgressStore from "../../persistence/ProgressStore";
import type { ProgressStatus } from "../../persistence/ProgressStore";
import { formatLength, UnitSettings } from "../../settings/units";
import BestRuns from "./BestRuns";
import { ConfirmButton } from "./controls";

const STATUS_TEXT: Readonly<Record<ProgressStatus, string>> = {
	carregando: "Carregando…",
	salvo: "Salvo automaticamente neste navegador.",
	recuperado: "O último salvamento estava danificado. Recuperamos o anterior.",
	falhou: "Não foi possível salvar. Tentaremos novamente.",
	"outra-aba": "O jogo está aberto em outra aba. Só ela salva o progresso.",
	"sem-armazenamento": "Este navegador não permite salvar. O progresso vale até você fechar a página.",
	danificado: "Não foi possível abrir o progresso salvo. Nada foi apagado, mas o de agora não está sendo salvo.",
	"versao-nova": "Salvo por uma versão mais recente do jogo. Recarregue a página.",
};

interface ProgressCardProps {
	progress: ProgressStore;
	units: UnitSettings;
	/** Modo de corrida escolhido */
	mode: RunMode | "off";
}

/** Créditos, distância de cada carro, situação da gravação e as melhores corridas */
export default function ProgressCard({ progress: store, units, mode }: ProgressCardProps) {
	const { status, progress } = useSyncExternalStore(store.subscribe, store.getState);
	return (
		<aside className="menu-aside">
			<h3>Progresso</h3>
			<dl>
				<div>
					<dt>Créditos</dt>
					<dd>{progress.credits.toLocaleString("pt-BR")}</dd>
				</div>
				{Object.entries(VEHICLE_DEFINITIONS).map(([id, { name }]) => (
					<div key={id}>
						<dt>{name}</dt>
						<dd>{formatLength("road", progress.cars[id]?.distance ?? 0, units)}</dd>
					</div>
				))}
			</dl>
			<p role="status">{STATUS_TEXT[status]}</p>
			{status === "danificado" && (
				<ConfirmButton confirm="Substituir o antigo" onClick={() => void store.replaceDamaged()}>
					Começar de novo
				</ConfirmButton>
			)}
			<BestRuns runs={progress.runs} mode={mode === "off" ? "livre" : mode} />
		</aside>
	);
}
