import { KeyboardEvent, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

import { VEHICLE_DEFINITIONS } from "../../data/vehicles";
import type { MenuCommand } from "../../input/GamepadMenuReader";
import type ProgressStore from "../../persistence/ProgressStore";
import type SettingsStore from "../../settings/SettingsStore";
import { SkewButton } from "./controls";
import { adjust, moveFocus } from "./focusNavigation";
import MenuStore, { MENU_TABS, MenuTab } from "./MenuStore";
import type { MenuActions } from "./mountMenu";
import CameraTab from "./tabs/CameraTab";
import ControlsTab from "./tabs/ControlsTab";
import DrivingTab from "./tabs/DrivingTab";
import GameTab from "./tabs/GameTab";
import GarageTab from "./tabs/GarageTab";
import InterfaceTab from "./tabs/InterfaceTab";
import SoundTab from "./tabs/SoundTab";
import TestsTab from "./tabs/TestsTab";
import VideoTab from "./tabs/VideoTab";

interface PauseMenuProps {
	store: MenuStore;
	settings: SettingsStore;
	progress: ProgressStore;
	actions: MenuActions;
}

export default function PauseMenu(props: PauseMenuProps) {
	const { open } = useSyncExternalStore(props.store.subscribe, props.store.getState);
	return open ? <OpenMenu {...props} /> : null;
}

function OpenMenu({ store, settings, progress, actions }: PauseMenuProps) {
	const { tab, vehicleId, place } = useSyncExternalStore(store.subscribe, store.getState);
	const state = useSyncExternalStore(settings.subscribe, settings.getState);
	const rootRef = useRef<HTMLDivElement>(null);
	const vehicle = VEHICLE_DEFINITIONS[vehicleId];
	/** Carro aberto na garagem; ao abrir o menu, o que está em uso */
	const [viewedId, setViewedId] = useState(vehicleId);

	useEffect(() => {
		const root = rootRef.current!;
		root.querySelector<HTMLElement>(".menu-continue")!.focus();
		store.onCommand = (command) => {
			// com o mouse, o contorno do foco não aparece; ao navegar, sim
			root.dataset.input = "keys";
			runCommand(root, store, actions, command);
		};
		return () => {
			store.onCommand = null;
		};
	}, [store, actions]);

	const tabProps = { settings, state };
	return (
		<div
			className="menu"
			ref={rootRef}
			role="dialog"
			aria-modal="true"
			aria-label="Jogo pausado"
			onPointerMove={(event) => (event.currentTarget.dataset.input = "mouse")}
		>
			<div className="menu-frame">
				<Tabs tab={tab} onSelect={(next) => store.set({ tab: next })} />
				<section className="menu-panel" key={tab} role="tabpanel" aria-label={tab}>
					{tab === "Jogo" && (
						<GameTab
							{...tabProps}
							vehicleId={vehicleId}
							place={place}
							progress={progress}
							actions={actions}
							onViewCar={(id) => {
								setViewedId(id);
								store.set({ tab: "Garagem" });
								focusPanel(rootRef.current!, '[aria-pressed="true"]');
							}}
						/>
					)}
					{tab === "Garagem" && (
						<GarageTab
							vehicleId={vehicleId}
							viewedId={viewedId}
							onView={setViewedId}
							units={state.units}
							progress={progress}
							actions={actions}
						/>
					)}
					{tab === "Direção" && <DrivingTab {...tabProps} vehicleId={vehicleId} vehicle={vehicle} />}
					{tab === "Câmera" && <CameraTab {...tabProps} />}
					{tab === "Interface" && <InterfaceTab {...tabProps} vehicle={vehicle} />}
					{tab === "Vídeo" && <VideoTab {...tabProps} actions={actions} />}
					{tab === "Som" && <SoundTab {...tabProps} />}
					{tab === "Controles" && <ControlsTab {...tabProps} />}
					{tab === "Testes" && <TestsTab {...tabProps} progress={progress} actions={actions} />}
				</section>
				<footer className="menu-footer">
					<strong>{vehicle.name}</strong>
					<SkewButton className="menu-continue" onClick={actions.resume}>
						Continuar
					</SkewButton>
				</footer>
			</div>
		</div>
	);
}

function runCommand(root: HTMLElement, store: MenuStore, actions: MenuActions, command: MenuCommand): void {
	const focused = document.activeElement;
	switch (command) {
		case "back":
			actions.resume();
			break;
		case "confirm":
			if (focused?.getAttribute("role") === "spinbutton") adjust(focused, 1);
			else if (focused instanceof HTMLElement) focused.click();
			break;
		case "previousTab":
		case "nextTab": {
			const step = command === "nextTab" ? 1 : -1;
			const index = MENU_TABS.indexOf(store.getState().tab) + step;
			store.set({ tab: MENU_TABS[(index + MENU_TABS.length) % MENU_TABS.length] });
			focusPanel(root);
			break;
		}
		case "left":
		case "right":
			if (adjust(focused, command === "right" ? 1 : -1)) break;
			selectIfTab(moveFocus(root, command));
			break;
		default:
			moveFocus(root, command);
	}
}

/** Leva o foco ao painel recém-aberto, que só entra na tela depois do render */
function focusPanel(root: HTMLElement, which = ""): void {
	requestAnimationFrame(() => root.querySelector<HTMLElement>(`.menu-panel [data-nav]${which}`)?.focus());
}

/** Andar pela barra de abas já troca de aba */
function selectIfTab(element: HTMLElement | null): void {
	if (element?.getAttribute("role") === "tab") element.click();
}

function Tabs({ tab, onSelect }: { tab: MenuTab; onSelect(tab: MenuTab): void }) {
	const listRef = useRef<HTMLDivElement>(null);

	// o destaque desliza até a aba escolhida; a largura muda quando a fonte chega e quando a janela muda
	useLayoutEffect(() => {
		const list = listRef.current!;
		const place = () => {
			const selected = list.querySelector<HTMLElement>('[aria-selected="true"]')!;
			list.style.setProperty("--tab-x", `${selected.offsetLeft}px`);
			list.style.setProperty("--tab-width", `${selected.offsetWidth}px`);
		};
		place();
		const observer = new ResizeObserver(place);
		for (const child of list.children) observer.observe(child);
		return () => observer.disconnect();
	}, [tab]);

	const keepNative = (event: KeyboardEvent) => {
		// Enter e espaço clicam na aba; o jogo não precisa saber
		if (event.key === "Enter" || event.key === " ") event.stopPropagation();
	};

	return (
		<nav className="menu-tabs">
			<div className="menu-tabs__list" role="tablist" ref={listRef} onKeyDown={keepNative}>
				{MENU_TABS.map((name) => (
					<button
						key={name}
						type="button"
						role="tab"
						className="menu-tab"
						data-nav
						aria-selected={name === tab}
						onClick={() => onSelect(name)}
					>
						{name}
					</button>
				))}
			</div>
			<span className="menu-tabs__keys" aria-hidden>
				<kbd>Q</kbd>
				<kbd>E</kbd>
			</span>
		</nav>
	);
}
