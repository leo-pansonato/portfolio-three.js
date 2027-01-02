import { useReadout } from "./readouts";
import { decimal } from "../../settings/units";

/** Resumir ordena as amostras: duas vezes por segundo basta */
const INTERVAL = 0.5;
const COLUMNS = ["median", "p95", "p99", "max"] as const;

/** Tempo de cada etapa do quadro e tamanho da imagem; só há medição com esta página aberta */
export default function PerformancePage() {
	const ref = useReadout<HTMLDivElement>((root, { readPerformance }) => {
		const { rows, drawCalls, triangles, heapMB, soundDelayMs, resolution } = readPerformance();
		const frame = rows[0].summary?.median;
		const facts = [
			frame ? decimal(1000 / frame) : "–",
			resolution.join(" × "),
			decimal(drawCalls),
			`${decimal(triangles / 1000)} mil`,
			heapMB === null ? "–" : `${decimal(heapMB)} MB`,
			soundDelayMs === null ? "–" : `${decimal(soundDelayMs)} ms`,
		];
		root.querySelectorAll("b").forEach((element, i) => (element.textContent = facts[i]));
		const body = root.querySelector("tbody")!;
		body.replaceChildren(
			...rows.map(({ label, summary }) => {
				const row = document.createElement("tr");
				for (const text of [label, ...COLUMNS.map((name) => (summary ? decimal(summary[name], 1) : "–"))])
					row.insertCell().textContent = text;
				return row;
			}),
		);
	}, INTERVAL);
	return (
		<div ref={ref}>
			<section className="tele-column">
				<div className="tele-block tele-block--fields">
					{["Quadros por segundo", "Resolução", "Objetos", "Triângulos", "Memória", "Atraso do som"].map(
						(label, i) => (
							<div
								key={label}
								className="tele-field"
								data-large={i === 0 || undefined}
								data-wide={i < 2 || undefined}
							>
								<span className="tele-label">{label}</span>
								<b />
							</div>
						),
					)}
				</div>
			</section>
			<section className="tele-column" data-side="right">
				<div className="tele-block">
					<span className="tele-label">Tempo por quadro (ms)</span>
					<table className="tele-table">
						<thead>
							<tr>
								<th />
								<th>Típico</th>
								<th>Pior 5%</th>
								<th>Pior 1%</th>
								<th>Máx.</th>
							</tr>
						</thead>
						<tbody />
					</table>
				</div>
			</section>
		</div>
	);
}
