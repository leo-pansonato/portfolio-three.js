import { ChangeEvent, useRef, useState, useSyncExternalStore } from "react";

import { VEHICLE_DEFINITIONS } from "../../data/vehicles";
import type { Progress } from "../../game/progress/progress";
import { openFile } from "../../persistence/progressRecord";
import type ProgressStore from "../../persistence/ProgressStore";
import type { ProgressStatus } from "../../persistence/ProgressStore";
import type { SpeedUnit } from "../../settings/settings";
import { SkewButton } from "./controls";

const STATUS_TEXT: Readonly<Record<ProgressStatus, string>> = {
	carregando: "Abrindo…",
	salvo: "Salvo neste navegador",
	recuperado: "O último registro estava danificado; voltamos ao anterior",
	falhou: "A última gravação falhou; vamos tentar de novo",
	"outra-aba": "O jogo está aberto em outra aba, e só ela salva",
	"sem-armazenamento": "O navegador não deixa salvar: exporte antes de sair",
	danificado: "O progresso salvo não abre. Nada foi apagado: importe um arquivo para continuar",
	"versao-nova": "Salvo por uma versão mais nova do jogo: recarregue a página",
};

const METERS = { kmh: { unit: "km", length: 1000 }, mph: { unit: "mi", length: 1609.344 } } as const;

function download(text: string): void {
	const link = document.createElement("a");
	link.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
	link.download = `progresso-${new Date().toISOString().slice(0, 10)}.json`;
	link.click();
	URL.revokeObjectURL(link.href);
}

/** Créditos, distância de cada carro, situação da gravação e o arquivo de cópia */
export default function ProgressCard({
	progress: store,
	speedUnit,
}: {
	progress: ProgressStore;
	speedUnit: SpeedUnit;
}) {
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
		if (opened.state === "versao-nova") setMessage("Arquivo de uma versão mais nova do jogo");
		else setMessage(opened.state === "bom" ? null : "Este arquivo não é um progresso válido");
	};
	const replace = async (next: Progress) => {
		setIncoming(null);
		setMessage(
			(await store.import(next)) ? "Progresso importado" : "Não foi possível gravar o progresso importado",
		);
	};

	return (
		<aside className="menu-aside menu-tests">
			<h3>Progresso</h3>
			<Summary progress={progress} speedUnit={speedUnit} />
			<p role="status">{message ?? STATUS_TEXT[status]}</p>
			{incoming ? (
				<>
					<h3>No arquivo</h3>
					<Summary progress={incoming} speedUnit={speedUnit} />
					<SkewButton onClick={() => void replace(incoming)}>Substituir o atual</SkewButton>
					<SkewButton onClick={() => setIncoming(null)}>Cancelar</SkewButton>
				</>
			) : (
				<>
					<SkewButton onClick={() => download(store.export())}>Exportar</SkewButton>
					{store.canImport && <SkewButton onClick={() => fileRef.current?.click()}>Importar</SkewButton>}
				</>
			)}
			<input ref={fileRef} type="file" accept="application/json" hidden onChange={(event) => void read(event)} />
		</aside>
	);
}

function Summary({ progress, speedUnit }: { progress: Progress; speedUnit: SpeedUnit }) {
	const { unit, length } = METERS[speedUnit];
	return (
		<dl>
			<dt>Créditos</dt>
			<dd>{progress.credits.toLocaleString("pt-BR")}</dd>
			{Object.entries(VEHICLE_DEFINITIONS).map(([id, { name }]) => (
				<div key={id} style={{ display: "contents" }}>
					<dt>{name}</dt>
					<dd>
						{((progress.cars[id]?.distance ?? 0) / length).toLocaleString("pt-BR", {
							maximumFractionDigits: 1,
						})}{" "}
						{unit}
					</dd>
				</div>
			))}
		</dl>
	);
}
