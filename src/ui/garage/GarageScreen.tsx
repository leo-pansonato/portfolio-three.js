import { ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";

import "./garage.css";

import type { GarageView } from "../../camera/GarageCamera";
import type GarageStore from "../../app/GarageStore";
import { VEHICLE_DEFINITIONS } from "../../data/vehicles";
import { TRACKS } from "../../data/world/tracks";
import { CRUISE_PAY } from "../../game/economy/CruisePay";
import { buyCar, carCost, ownsCar, resaleOf, sellCar } from "../../game/economy/dealership";
import { performanceIndex } from "../../game/garage/performance";
import { buildOf, carOf, Progress } from "../../game/progress/progress";
import type ProgressStore from "../../persistence/ProgressStore";
import type SettingsStore from "../../settings/SettingsStore";
import { decimal, formatQuantity, UnitSettings } from "../../settings/units";
import type { PadInput } from "../../input/InputManager";
import ClassBadge from "../ClassBadge";
import { ConfirmButton, SkewButton } from "../menu/controls";
import { pressShortcut } from "../menu/focusNavigation";
import { price } from "../menu/garage/labels";
import { CarBuild, useFigures } from "../menu/garage/useFigures";
import type MenuStore from "../menu/MenuStore";
import type { MenuActions } from "../menu/mountMenu";
import { Hint, Legend, usePrompts } from "../prompts/Prompt";
import TuningScreen from "./tuning/TuningScreen";

/** O que a tela pede à garagem */
export interface GarageControls {
	readonly store: GarageStore;
	look(bay: number): void;
	drive(): void;
	/** Abre a tunagem do carro em foco */
	tune(): void;
	/** Volta à câmera da vaga, do passeio da abertura ou da tunagem */
	choose(): boolean;
	/** Mostra de perto uma parte do carro em tunagem */
	show(view: GarageView): void;
	turnDestination(step: number): void;
}

interface GarageScreenProps {
	store: MenuStore;
	settings: SettingsStore;
	progress: ProgressStore;
	actions: MenuActions;
	garage: GarageControls;
	input: PadInput;
}

/** Deslize que troca de vaga (px) */
const SWIPE = 50;

/** O que a garagem mostra: nada com o menu aberto, a tunagem ou a escolha do carro */
export default function GarageScreen(props: GarageScreenProps) {
	const { store, settings, progress, actions, garage } = props;
	const { open } = useSyncExternalStore(store.subscribe, store.getState);
	const { phase, bays, focus } = useSyncExternalStore(garage.store.subscribe, garage.store.getState);
	const { units } = useSyncExternalStore(settings.subscribe, settings.getState);
	const id = bays[focus];
	if (open || phase === "away" || phase === "leaving") return null;
	if (phase === "tuning" && id)
		return <TuningScreen vehicleId={id} garage={garage} progress={progress} actions={actions} units={units} />;
	return <ChoosingScreen {...props} touring={phase === "details"} />;
}

/** O carro em foco, o que fazer com ele, para onde ir e as teclas. Sem fundo, por cima da imagem */
function ChoosingScreen({
	settings,
	progress,
	actions,
	garage,
	input,
	touring,
}: GarageScreenProps & { touring: boolean }) {
	const isTouch = usePrompts().device === "touch";
	const rootRef = useRef<HTMLElement>(null);
	const { bays, focus } = useSyncExternalStore(garage.store.subscribe, garage.store.getState);
	const { game, units } = useSyncExternalStore(settings.subscribe, settings.getState);
	const { progress: saved, status } = useSyncExternalStore(progress.subscribe, progress.getState);
	/** Muda quando o jogador desiste. Como trocar de carro ou de destino, desfaz o pedido de confirmação */
	const [attempt, setAttempt] = useState(0);
	const id = bays[focus];
	const offer = id && offerText(saved, id);
	useEffect(() => {
		garage.store.onCommand = (command) => {
			if (command === "back") setAttempt((now) => now + 1);
			else pressShortcut(rootRef.current!, command);
		};
		return () => {
			garage.store.onCommand = null;
		};
	}, [garage]);
	return (
		<>
			{isTouch && <SwipeArea onSwipe={(step) => bays[focus + step] !== undefined && garage.look(focus + step)} />}
			{/* no passeio ela já fica desenhada, invisível: a primeira pintura travaria a troca de vaga */}
			<section
				className="garage"
				ref={rootRef}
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
							{offer && <p>{offer}</p>}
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
					{id && (
						<CarActions
							key={`${id} ${game.trackId} ${attempt}`}
							vehicleId={id}
							progress={saved}
							garage={garage}
							trade={(change) => void actions.trade(change)}
						/>
					)}
					{/* nos outros dispositivos há um botão para isso */}
					{isTouch && <SkewButton onClick={() => input.emit("togglePause")}>Menu</SkewButton>}
				</div>
				{status === "falhou" && <p role="status">Não foi possível salvar. Tente novamente.</p>}
				<Legend>
					<Hint of="horizontal">Carro</Hint>
					{id && <Hint of="vertical">Destino</Hint>}
					<Hint of="menu">Menu</Hint>
				</Legend>
			</section>
			{touring && <TourCover onSkip={garage.choose} />}
		</>
	);
}

/** Situação do carro em foco; vazio quando é do jogador */
function offerText(progress: Progress, vehicleId: string): string {
	if (ownsCar(progress, vehicleId)) return "";
	if (progress.garage.length === 0) return "O primeiro carro é grátis. Experimente antes de escolher";
	const missing = carCost(progress, vehicleId) - progress.credits;
	if (missing <= 0) return `À venda · você tem ${price(progress.credits)} créditos`;
	return `À venda por ${price(carCost(progress, vehicleId))} · faltam ${price(missing)} créditos. Dirigir rende ${CRUISE_PAY} por minuto`;
}

interface CarActionsProps {
	vehicleId: string;
	progress: Progress;
	garage: GarageControls;
	trade(change: (progress: Progress) => Progress): void;
}

/** Dirigir, melhorar, comprar ou vender o carro em foco */
function CarActions({ vehicleId, progress, garage, trade }: CarActionsProps): ReactNode {
	const cost = carCost(progress, vehicleId);
	const buy = () => trade((now) => buyCar(now, vehicleId, cost));
	const drive = (
		<SkewButton className="garage-drive" shortcut="confirm" onClick={garage.drive}>
			Dirigir
		</SkewButton>
	);
	if (ownsCar(progress, vehicleId)) {
		const resale = resaleOf(progress, vehicleId);
		return (
			<>
				{drive}
				<SkewButton shortcut="action" onClick={garage.tune}>
					Tunagem
				</SkewButton>
				{resale !== null && (
					<ConfirmButton
						shortcut="extra"
						confirm="Confirmar venda"
						onClick={() => trade((now) => sellCar(now, vehicleId))}
					>{`Vender por ${price(resale)}`}</ConfirmButton>
				)}
			</>
		);
	}
	if (progress.garage.length === 0) {
		return (
			<>
				{drive}
				<ConfirmButton shortcut="action" confirm="Confirmar escolha" onClick={buy}>
					Ficar com este carro
				</ConfirmButton>
			</>
		);
	}
	if (cost > progress.credits) return null;
	return (
		<ConfirmButton className="garage-drive" shortcut="confirm" confirm="Confirmar compra" onClick={buy}>
			{`Comprar por ${price(cost)}`}
		</ConfirmButton>
	);
}

/** Atrás dos botões: deslizar o dedo puxa o carro vizinho, como numa galeria */
function SwipeArea({ onSwipe }: { onSwipe(step: number): void }) {
	const areaRef = useRef<HTMLDivElement>(null);
	const start = useRef(0);

	// sem isto, o navegador dá impulso ao deslize e engole o toque seguinte
	useEffect(() => {
		const area = areaRef.current!;
		const block = (event: Event) => event.preventDefault();
		area.addEventListener("touchstart", block, { passive: false });
		return () => area.removeEventListener("touchstart", block);
	}, []);

	return (
		<div
			className="garage-swipe"
			ref={areaRef}
			onPointerDown={(event) => (start.current = event.clientX)}
			onPointerUp={(event) => {
				const moved = event.clientX - start.current;
				if (Math.abs(moved) > SWIPE) onSwipe(moved < 0 ? 1 : -1);
			}}
		/>
	);
}

/** Cobre a tela durante o passeio da abertura: um toque em qualquer lugar, ou qualquer tecla, leva à vaga */
function TourCover({ onSkip }: { onSkip(): void }) {
	useEffect(() => {
		// as teclas de comando já chegam pelo jogo; aqui, as outras
		const skip = (event: KeyboardEvent) => {
			if (!event.ctrlKey && !event.altKey && !event.metaKey) onSkip();
		};
		window.addEventListener("keyup", skip);
		return () => window.removeEventListener("keyup", skip);
	}, [onSkip]);
	return (
		<button type="button" className="garage-tour" aria-label="Ir para a garagem" tabIndex={-1} onClick={onSkip} />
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
