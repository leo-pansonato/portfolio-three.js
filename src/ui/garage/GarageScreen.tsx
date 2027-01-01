import { useSyncExternalStore } from "react";

import "./garage.css";

import type GarageStore from "../../app/GarageStore";
import { VEHICLE_DEFINITIONS } from "../../data/vehicles";
import { TRACKS } from "../../data/world/tracks";
import { performanceIndex } from "../../game/garage/performance";
import { buildOf, carOf } from "../../game/progress/progress";
import type ProgressStore from "../../persistence/ProgressStore";
import type SettingsStore from "../../settings/SettingsStore";
import { decimal, formatQuantity, UnitSettings } from "../../settings/units";
import ClassBadge from "../ClassBadge";
import { SkewButton } from "../menu/controls";
import { CarBuild, useFigures } from "../menu/garage/useFigures";
import type MenuStore from "../menu/MenuStore";
import type { MenuActions } from "../menu/mountMenu";

/** O que a tela pede à garagem */
export interface GarageControls {
	readonly store: GarageStore;
	look(bay: number): void;
	drive(): void;
	inspect(): void;
	turnDestination(step: number): void;
}

interface GarageScreenProps {
	store: MenuStore;
	settings: SettingsStore;
	progress: ProgressStore;
	actions: MenuActions;
	garage: GarageControls;
}

/** Tela da garagem: o carro em foco, para onde ir e as teclas. Sem fundo, por cima da imagem */
export default function GarageScreen({ store, settings, progress, actions, garage }: GarageScreenProps) {
	const { open } = useSyncExternalStore(store.subscribe, store.getState);
	const { phase, bays, focus } = useSyncExternalStore(garage.store.subscribe, garage.store.getState);
	const { game, units } = useSyncExternalStore(settings.subscribe, settings.getState);
	const { progress: saved } = useSyncExternalStore(progress.subscribe, progress.getState);
	if (open || (phase !== "choosing" && phase !== "details")) return null;
	const touring = phase === "details";
	const id = bays[focus];
	return (
		<>
			{/* no passeio ela já fica desenhada, invisível: a primeira pintura travaria a troca de vaga */}
			<section
				className="garage"
				aria-label="Garagem"
				inert={touring}
				// o clique não leva o foco: Enter continua sendo "Dirigir"
				onMouseDown={(event) => event.preventDefault()}
			>
				<div className="garage-car" key={focus} aria-live="polite">
					{id ? (
						<>
							<h1>{VEHICLE_DEFINITIONS[id].name}</h1>
							<Strengths actions={actions} units={units} vehicleId={id} {...buildOf(carOf(saved, id))} />
						</>
					) : (
						<>
							<h1>Vaga livre</h1>
							<p>Espaço para mais um carro</p>
						</>
					)}
				</div>
				<div className="garage-bays">
					<Arrow label="Vaga anterior" disabled={focus === 0} onClick={() => garage.look(focus - 1)} />
					{bays.map((car, bay) => (
						<button
							key={bay}
							type="button"
							className="garage-bay"
							aria-label={`Vaga ${bay + 1}: ${car ? VEHICLE_DEFINITIONS[car].name : "livre"}`}
							aria-current={bay === focus}
							data-empty={car === null || undefined}
							onClick={() => garage.look(bay)}
						/>
					))}
					<Arrow
						next
						label="Próxima vaga"
						disabled={focus === bays.length - 1}
						onClick={() => garage.look(focus + 1)}
					/>
				</div>
				{id && (
					<div className="garage-destination">
						<span>Destino</span>
						<Arrow label="Destino anterior" onClick={() => garage.turnDestination(-1)} />
						<b aria-live="polite">{TRACKS[game.trackId].name}</b>
						<Arrow next label="Próximo destino" onClick={() => garage.turnDestination(1)} />
					</div>
				)}
				<div className="garage-actions">
					<SkewButton className="garage-drive" onClick={garage.drive}>
						{id ? "Dirigir" : "Ver carros à venda"}
					</SkewButton>
					{id && <SkewButton onClick={garage.inspect}>Ver detalhes</SkewButton>}
				</div>
				<p className="garage-keys" aria-hidden>
					<kbd>←</kbd>
					<kbd>→</kbd> Carro <kbd>↑</kbd>
					<kbd>↓</kbd> Destino <kbd>E</kbd> Detalhes <kbd>Esc</kbd> Menu
				</p>
			</section>
			{touring && (
				<div className="garage-hint" onMouseDown={(event) => event.preventDefault()}>
					<button type="button" onClick={garage.drive}>
						<kbd>Enter</kbd> Dirigir
					</button>
					<button type="button" onClick={() => garage.look(focus)}>
						<kbd>←</kbd>
						<kbd>→</kbd> Ver a garagem
					</button>
				</div>
			)}
		</>
	);
}

/** Classe do carro e dois números que o resumem; ao deslizar pelas vagas, os já medidos aparecem na hora */
function Strengths({ actions, units, ...build }: CarBuild & { actions: MenuActions; units: UnitSettings }) {
	const figures = useFigures(actions, build);
	return (
		<div className="garage-strengths">
			<ClassBadge index={figures && performanceIndex(figures.lap)} />
			<span>{figures ? formatQuantity("power", figures.power, units) : "…"}</span>
			<span>
				{figures
					? `0 a ${formatQuantity("speed", 100 / 3.6, units)} em ${decimal(figures.launch, 1)}\u00a0s`
					: "…"}
			</span>
		</div>
	);
}

interface ArrowProps {
	label: string;
	next?: boolean;
	disabled?: boolean;
	onClick(): void;
}

function Arrow({ label, next, disabled, onClick }: ArrowProps) {
	return (
		<button type="button" className="garage-arrow" aria-label={label} disabled={disabled} onClick={onClick}>
			<svg viewBox="0 0 8 14" aria-hidden>
				<path d={next ? "M1 1l6 6-6 6" : "M7 1L1 7l6 6"} />
			</svg>
		</button>
	);
}
