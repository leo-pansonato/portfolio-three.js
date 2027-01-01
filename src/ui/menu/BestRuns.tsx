import { VEHICLE_DEFINITIONS } from "../../data/vehicles";
import { PERFORMANCE_CLASSES } from "../../game/garage/performance";
import { Progress, runsOfClass } from "../../game/progress/progress";
import { RUN_MODES, RunMode } from "../../game/scoring/rules";
import ClassBadge from "../ClassBadge";
import { formatPoints } from "../score/scoreView";

/** Da mais rápida para a mais lenta; por último, as corridas de antes das classes */
const CLASSES = [...PERFORMANCE_CLASSES.map(({ name }) => name).reverse(), null];

/** A melhor corrida de cada classe neste modo */
export default function BestRuns({ runs, mode }: { runs: Progress["runs"]; mode: RunMode }) {
	const best = CLASSES.flatMap((name) => runsOfClass(runs[mode], name).slice(0, 1));
	return (
		<section className="menu-runs">
			<h3>Melhores corridas</h3>
			<p>
				{RUN_MODES[mode].name}
				{best.length === 0 && ": nenhuma ainda"}
			</p>
			<ol>
				{best.map((run) => (
					<li key={run.index}>
						<ClassBadge index={run.index} missing="Sem classe" />
						<span>{VEHICLE_DEFINITIONS[run.vehicleId]?.name ?? "—"}</span>
						<b>{formatPoints(run.points)}</b>
					</li>
				))}
			</ol>
		</section>
	);
}
