import { ChangeEvent, useRef, useState, useSyncExternalStore } from "react";

import { VEHICLE_DEFINITIONS } from "../../data/vehicles";
import type { RunMode } from "../../game/scoring/rules";
import type { Progress } from "../../game/progress/progress";
import { openFile } from "../../persistence/progressRecord";
import type ProgressStore from "../../persistence/ProgressStore";
import type { ProgressStatus } from "../../persistence/ProgressStore";
import { formatLength, UnitSettings } from "../../settings/units";
import BestRuns from "./BestRuns";
import { SkewButton } from "./controls";

const STATUS_TEXT: Readonly<Record<ProgressStatus, string>> = {
	carregando: "Carregando…",
	salvo: "Salvo automaticamente neste navegador.",
	recuperado: "O último salvamento estava danificado. Recuperamos o anterior.",
	falhou: "Não foi possível salvar. Tentaremos novamente.",
	"outra-aba": "O jogo está aberto em outra aba. Só ela salva o progresso.",
	"sem-armazenamento": "Este navegador não permite salvar. Baixe uma cópia antes de sair.",
	danificado: "Não foi possível abrir o progresso salvo. Nada foi apagado: restaure uma cópia para continuar.",
	"versao-nova": "Salvo por uma versão mais recente do jogo. Recarregue a página.",
};

function download(text: string): void {
	const link = document.createElement("a");
	link.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
	link.download = `progresso-${new Date().toISOString().slice(0, 10)}.json`;
	link.click();
	URL.revokeObjectURL(link.href);
}

interface ProgressCardProps {
	progress: ProgressStore;
	units: UnitSettings;
	/** Modo de corrida escolhido */
	mode: RunMode | "off";
}

/** Créditos, distância de cada carro, situação da gravação, o arquivo de cópia e as melhores corridas */
export default function ProgressCard({ progress: store, units, mode }: ProgressCardProps) {
	const { status, progress } = useSyncExternalStore(store.subscribe, store.getState);
	const fileRef = useRef<HTMLInputElement>(null);
	/** Lido do arquivo e à espera da confirmação */
	const [incoming, setIncoming] = useState<Progress | null>(null);
	const [message, setMessage] = useState<string | null>(null);

	const read = async (event: ChangeEvent<HTMLInputElement>) => {
		const { files } = event.target;
		const text = await files?.[0]?.text();
		event.target.value = "";
		if (text === undefined) return;
		const opened = openFile(text);
		setIncoming(opened.state === "bom" ? opened.progress : null);
		if (opened.state === "versao-nova") setMessage("Esta cópia é de uma versão mais recente do jogo.");
		else setMessage(opened.state === "bom" ? null : "Este arquivo não é uma cópia válida.");
	};
	const replace = async (next: Progress) => {
		setIncoming(null);
		setMessage((await store.import(next)) ? "Cópia restaurada." : "Não foi possível restaurar a cópia.");
	};

	return (
		<aside className="menu-aside menu-tests">
			<h3>Progresso</h3>
			<Summary progress={progress} units={units} />
			<p role="status">{message ?? STATUS_TEXT[status]}</p>
			{incoming ? (
				<>
					<h3>Cópia escolhida</h3>
					<Summary progress={incoming} units={units} />
					<SkewButton onClick={() => void replace(incoming)}>Substituir progresso</SkewButton>
					<SkewButton onClick={() => setIncoming(null)}>Cancelar</SkewButton>
				</>
			) : (
				<>
					<SkewButton onClick={() => download(store.export())}>Baixar cópia</SkewButton>
					{store.canImport && (
						<SkewButton onClick={() => fileRef.current?.click()}>Restaurar cópia</SkewButton>
					)}
				</>
			)}
			<input ref={fileRef} type="file" accept="application/json" hidden onChange={(event) => void read(event)} />
			<BestRuns runs={progress.runs} mode={mode === "off" ? "livre" : mode} />
		</aside>
	);
}

function Summary({ progress, units }: { progress: Progress; units: UnitSettings }) {
	return (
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
	);
}
