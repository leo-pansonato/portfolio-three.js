import { useReadout } from "./readouts";
import { decimal } from "../../settings/units";

/** Resumir ordena as amostras: duas vezes por segundo basta */
const INTERVAL = 0.5;
const COLUMNS = ["median", "p95", "p99", "max"] as const;

function fill(table: HTMLTableElement, rows: readonly (readonly string[])[]): void {
	table.tBodies[0].replaceChildren(
		...rows.map((texts) => {
			const row = document.createElement("tr");
			for (const text of texts) row.insertCell().textContent = text;
			return row;
		}),
	);
}

/** Tempo de cada etapa do quadro e tamanho da imagem; só há medição com esta página aberta */
export default function PerformancePage() {
	const ref = useReadout<HTMLDivElement>((root, { readPerformance }) => {
		const { rows, drawCalls, triangles, heapMB, soundDelayMs, resolution, probing, probe } = readPerformance();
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
		const testing = probing !== null || probe.length > 0;
		const [times, steps] = root.querySelectorAll("table");
		times.hidden = testing;
		steps.hidden = !testing;
		const title = probing ?? (testing ? "Teste de lentidão (ms)" : "Tempo por quadro (ms)");
		root.querySelector("[data-title]")!.textContent = title;
		if (testing)
			fill(
				steps,
				probe.map(({ label, frame, worst, work }) => [
					label,
					decimal(1000 / frame),
					...[frame, worst, work].map((value) => decimal(value, 1)),
				]),
			);
		else
			fill(
				times,
				rows.map(({ label, summary }) => [
					label,
					...COLUMNS.map((name) => (summary ? decimal(summary[name], 1) : "–")),
				]),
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
					<span className="tele-label" data-title />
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
					<table className="tele-table" hidden>
						<thead>
							<tr>
								<th />
								<th>Quadros/s</th>
								<th>Típico</th>
								<th>Pior 5%</th>
								<th>Jogo</th>
							</tr>
						</thead>
						<tbody />
					</table>
				</div>
			</section>
		</div>
	);
}
