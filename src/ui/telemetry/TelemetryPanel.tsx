import { ReactNode } from "react";

import "./telemetry.css";

import { ControlPrompt } from "../prompts/Prompt";
import { TELEMETRY_PAGES, TelemetryPageId } from "./pages";
import PerformancePage from "./PerformancePage";
import { FeedContext } from "./readouts";
import type TelemetryFeed from "./TelemetryFeed";
import { AssistsPage, BodyPage, GeneralPage } from "./vehiclePages";
import WheelPage, { BRAKES_PAGE, GRIP_PAGE, SUSPENSION_PAGE, TIRES_PAGE } from "./WheelPage";

const CONTENT: Readonly<Record<TelemetryPageId, ReactNode>> = {
	geral: <GeneralPage />,
	carroceria: <BodyPage />,
	pneus: <WheelPage {...TIRES_PAGE} />,
	aderencia: <WheelPage {...GRIP_PAGE} />,
	suspensao: <WheelPage {...SUSPENSION_PAGE} />,
	freios: <WheelPage {...BRAKES_PAGE} />,
	assistencias: <AssistsPage />,
	desempenho: <PerformancePage />,
};

/** Telemetria em páginas sobre a pista, com o centro livre para o carro */
export default function TelemetryPanel({ feed, page }: { feed: TelemetryFeed; page: TelemetryPageId }) {
	return (
		<FeedContext value={feed}>
			<div className="tele" key={page}>
				<h2 className="tele-title">{TELEMETRY_PAGES.find(({ id }) => id === page)!.title}</h2>
				{CONTENT[page]}
				<p className="tele-keys">
					<span className="prompt">
						<ControlPrompt control="toggleTelemetry" /> Fechar
					</span>
					<span className="prompt">
						<ControlPrompt control="nextTelemetryPage" /> Próxima
					</span>
				</p>
			</div>
		</FeedContext>
	);
}
