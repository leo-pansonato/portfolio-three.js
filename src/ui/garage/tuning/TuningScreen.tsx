import { ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";

import "./tuning.css";

import { VEHICLE_DEFINITIONS } from "../../../data/vehicles";
import { PartKind, sameParts, VehicleParts } from "../../../data/vehicles/parts";
import { sameTuning, Tuning } from "../../../data/vehicles/tuning";
import { buildCar, costOf } from "../../../game/economy/workshop";
import { buildOf, carOf } from "../../../game/progress/progress";
import type { MenuCommand } from "../../../input/GamepadMenuReader";
import type ProgressStore from "../../../persistence/ProgressStore";
import type { UnitSettings } from "../../../settings/units";
import { SkewButton } from "../../menu/controls";
import { Hint, Legend } from "../../prompts/Prompt";
import { adjust, Direction, moveFocus, pressShortcut } from "../../menu/focusNavigation";
import { price } from "../../menu/garage/labels";
import { useFigures } from "../../menu/garage/useFigures";
import type { MenuActions } from "../../menu/mountMenu";
import type { GarageControls } from "../GarageScreen";
import AutoUpgrade from "./AutoUpgrade";
import FineTune from "./FineTune";
import { CATEGORIES, PARTS } from "./partTexts";
import PartLevels from "./PartLevels";
import SavedSetups from "./SavedSetups";
import StatsPanel from "./StatsPanel";
import Tile from "./Tile";
import { TUNE_SECTIONS } from "./tuneSections";

const PAGES = {
	home: "Melhorias e ajustes",
	upgrades: "Melhorias",
	auto: "Melhoria automática",
	tune: "Ajuste fino",
	setups: "Ajustes guardados",
} as const;
type Page = keyof typeof PAGES;

interface TuningScreenProps {
	vehicleId: string;
	garage: GarageControls;
	progress: ProgressStore;
	actions: MenuActions;
	units: UnitSettings;
}

/** Tunagem do carro em uso: peças, melhoria automática, ajuste fino e ajustes guardados */
export default function TuningScreen({ vehicleId, garage, progress: store, actions, units }: TuningScreenProps) {
	const { progress, status } = useSyncExternalStore(store.subscribe, store.getState);
	const car = carOf(progress, vehicleId);
	const current = buildOf(car);
	const rootRef = useRef<HTMLElement>(null);
	const [page, setPage] = useState<Page>("home");
	/** Categoria de peças aberta; null = a lista delas */
	const [category, setCategory] = useState<number | null>(null);
	const [part, setPart] = useState<PartKind>("tires");
	const [section, setSection] = useState(0);
	/** Peças escolhidas e ainda não compradas nem instaladas */
	const [plan, setPlan] = useState<VehicleParts | null>(null);
	/** Ajustes de quando o ajuste fino abriu, para comparar */
	const [baseline, setBaseline] = useState<Tuning>(current.tuning);

	const parts = plan ?? current.parts;
	const changed = !sameParts(parts, current.parts);
	const tuning = page === "tune";
	const now = useFigures(actions, { vehicleId, ...current, tuning: tuning ? baseline : current.tuning });
	// no ajuste fino, só as peças que o carro já tem
	const planned = useFigures(actions, {
		vehicleId,
		parts: tuning ? current.parts : parts,
		tuning: current.tuning,
	});
	const comparing = tuning ? !sameTuning(current.tuning, baseline) : changed;

	const open = (next: Page) => {
		setPage(next);
		setCategory(null);
		if (next === "tune") setBaseline(current.tuning);
	};
	const openCategory = (index: number) => {
		setCategory(index);
		setPart(CATEGORIES[index].parts[0]);
	};
	const openPart = (kind: PartKind) => {
		setPage("upgrades");
		setCategory(CATEGORIES.findIndex((other) => other.parts.includes(kind)));
		setPart(kind);
	};
	const back = () => {
		if (category !== null) setCategory(null);
		else if (page !== "home") open("home");
		else garage.choose();
	};

	const inCategory = page === "upgrades" && category !== null;
	const view = tuning ? "adjust" : inCategory ? PARTS[part].view : "tuning";
	useEffect(() => garage.show(view), [garage, view]);

	// uma tela nova começa no escolhido ou no primeiro botão
	useEffect(() => {
		focusStart(rootRef.current!);
	}, [page, category, section]);

	// o botão em foco pode ter sumido (comprar, desfazer): sem isto, o teclado e o controle recomeçariam do zero
	useEffect(() => {
		if (document.activeElement === document.body) focusStart(rootRef.current!);
	});

	// escolhida a peça, o passo seguinte é comprar; voltar leva de novo às peças, sem desistir dela
	useEffect(() => {
		const root = rootRef.current!;
		if (plan && root.dataset.input === "keys") root.querySelector<HTMLElement>(".tuning-buy")?.focus();
	}, [plan]);

	const runCommand = (command: MenuCommand) => {
		const root = rootRef.current!;
		root.dataset.input = "keys";
		const focused = document.activeElement;
		if (command === "back") {
			if (focused?.closest(".tuning-offer")) focusStart(root);
			else back();
		} else if (command === "action" || command === "extra") pressShortcut(root, command);
		else if (command === "confirm") (focused as HTMLElement | null)?.click();
		else if (command === "previousTab" || command === "nextTab") {
			const step = command === "nextTab" ? 1 : -1;
			if (tuning) setSection((section + step + TUNE_SECTIONS.length) % TUNE_SECTIONS.length);
			else if (inCategory) openCategory((category + step + CATEGORIES.length) % CATEGORIES.length);
		} else if ((command === "left" || command === "right") && adjust(focused, command === "right" ? 1 : -1)) return;
		else moveFocus(root, command as Direction);
	};
	const latest = useRef(runCommand);
	useEffect(() => {
		latest.current = runCommand;
	});
	useEffect(() => {
		garage.store.onCommand = (command) => latest.current(command);
		return () => {
			garage.store.onCommand = null;
		};
	}, [garage]);

	let content: ReactNode;
	if (page === "home") {
		content = (
			<div className="tuning-tiles">
				<Tile
					title="Melhorias"
					note="Escolher peça por peça"
					icon={HOME_ICONS.upgrades}
					onClick={() => open("upgrades")}
				/>
				<Tile
					title="Automática"
					note="Montar para uma classe"
					icon={HOME_ICONS.auto}
					onClick={() => open("auto")}
				/>
				<Tile
					title="Ajuste fino"
					note="Acertar o comportamento"
					icon={HOME_ICONS.tune}
					onClick={() => open("tune")}
				/>
				<Tile
					title="Guardados"
					note={`Ajuste ${car.setup + 1} em uso`}
					icon={HOME_ICONS.setups}
					onClick={() => open("setups")}
				/>
			</div>
		);
	} else if (page === "auto") {
		content = (
			<AutoUpgrade
				vehicleId={vehicleId}
				actions={actions}
				tuning={current.tuning}
				parts={parts}
				onPlan={setPlan}
			/>
		);
	} else if (page === "setups") {
		content = <SavedSetups car={car} vehicleId={vehicleId} actions={actions} />;
	} else if (tuning) {
		content = (
			<FineTune
				vehicleId={vehicleId}
				build={current}
				actions={actions}
				units={units}
				section={section}
				onSection={setSection}
				onOpenPart={openPart}
			/>
		);
	} else if (category === null) {
		content = (
			<div className="tuning-tiles">
				{CATEGORIES.map(({ name, icon, parts: kinds }, index) => (
					<Tile
						key={name}
						title={name}
						note={installedNote(kinds.filter((kind) => parts[kind] > 0).length, kinds.length)}
						icon={icon}
						onClick={() => openCategory(index)}
					/>
				))}
			</div>
		);
	} else {
		content = (
			<PartLevels
				kinds={CATEGORIES[category].parts}
				kind={part}
				onKind={setPart}
				car={car}
				parts={parts}
				tuning={current.tuning}
				vehicleId={vehicleId}
				actions={actions}
				onChange={setPlan}
			/>
		);
	}

	const cost = costOf(car, parts);
	const buy = () =>
		void actions
			.trade((saved) => buildCar(saved, vehicleId, { ...buildOf(carOf(saved, vehicleId)), parts }))
			.then((done) => done && setPlan(null));

	return (
		<section
			className="tuning"
			aria-label="Tunagem"
			ref={rootRef}
			data-page={page}
			onPointerMove={(event) => (event.currentTarget.dataset.input = "mouse")}
			onPointerDown={(event) => (event.currentTarget.dataset.input = "mouse")}
		>
			<header className="tuning-top">
				<div>
					<p>{VEHICLE_DEFINITIONS[vehicleId].name}</p>
					<h1>{inCategory ? CATEGORIES[category].name : PAGES[page]}</h1>
				</div>
				<p className="tuning-credits">
					<b>{price(progress.credits)}</b> créditos
				</p>
			</header>
			<div className="tuning-main">{content}</div>
			<StatsPanel now={now} next={comparing ? planned : undefined} units={units}>
				{changed && !tuning && (
					<div className="tuning-offer">
						{cost > progress.credits ? (
							<p role="status">Faltam {price(cost - progress.credits)} créditos</p>
						) : (
							<SkewButton className="tuning-buy" shortcut="action" onClick={buy}>
								{cost === 0 ? "Instalar" : `Comprar por ${price(cost)}`}
							</SkewButton>
						)}
						<SkewButton shortcut="extra" onClick={() => setPlan(null)}>
							Desfazer
						</SkewButton>
					</div>
				)}
				{status === "falhou" && <p role="status">Não foi possível salvar. Tente novamente.</p>}
			</StatsPanel>
			<footer className="tuning-keys">
				<button type="button" onClick={back}>
					<Hint of="back">Voltar</Hint>
				</button>
				<Legend>
					<Hint of="confirm">Selecionar</Hint>
					{(tuning || inCategory) && (
						<Hint of="tabs">{tuning ? "Trocar de área" : "Trocar de categoria"}</Hint>
					)}
				</Legend>
			</footer>
		</section>
	);
}

/** Foco no escolhido ou no primeiro botão da página, sem mexer na rolagem */
function focusStart(root: HTMLElement): void {
	const main = root.querySelector(".tuning-main")!;
	const start = main.querySelector<HTMLElement>('[data-nav][aria-pressed="true"]');
	(start ?? main.querySelector<HTMLElement>("[data-nav]"))?.focus({ preventScroll: true });
}

/** Traço em 32 × 32 */
const HOME_ICONS = {
	upgrades: "M20 5a7 7 0 0 0-6 9L4 24l4 4 10-10a7 7 0 0 0 9-8l-4 4-4-1-1-4z",
	auto: "M18 3 7 18h8l-1 11 11-15h-8z",
	tune: "M4 9h12M22 9h6M4 23h6M16 23h12M19 6v6M13 20v6",
	setups: "M8 4h16v24l-8-6-8 6z",
} as const;

function installedNote(changed: number, total: number): string {
	if (changed === 0) return "Tudo original";
	return total === 1 ? "Melhorado" : `${changed} de ${total} melhorados`;
}
