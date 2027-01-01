import { useSyncExternalStore } from "react";

import HudStore from "../HudStore";
import ScorePanel, { RunCard } from "../score/ScorePanel";
import TelemetryPanel from "../telemetry/TelemetryPanel";
import GearIndicator from "./GearIndicator";
import Speedometer from "./Speedometer";
import Tachometer from "./Tachometer";
import TelltaleArc from "./TelltaleArc";

/** HUD de corrida: o React só renderiza estrutura e mudanças discretas (veículo, marcha, visibilidade) */
export default function Hud({ store }: { store: HudStore }) {
	const state = useSyncExternalStore(store.subscribe, store.getState);
	if (!state.spec) return null;

	return (
		<div
			className="hud"
			data-visible={state.visible}
			data-display={state.display}
			data-reduced-motion={state.reducedMotion}
		>
			{state.hint && <p className="hud-hint">{state.hint}</p>}
			{state.score && <ScorePanel store={store} score={state.score} />}
			{state.summary && <RunCard summary={state.summary} />}
			{state.telemetryPage ? (
				<TelemetryPanel feed={store.telemetry} page={state.telemetryPage} />
			) : (
				<div className="hud-cluster">
					<Tachometer
						store={store}
						spec={state.spec}
						reducedMotion={state.reducedMotion}
						telltales={state.assists && <TelltaleArc lamps={state.lamps} assists={state.assists} />}
					>
						<GearIndicator
							gear={state.gear}
							previousGear={state.previousGear}
							refusedShifts={state.refusedShifts}
						/>
					</Tachometer>
					<Speedometer store={store} unit={state.units.speed} />
				</div>
			)}
		</div>
	);
}
