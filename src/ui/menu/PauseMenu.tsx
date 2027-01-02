import { KeyboardEvent, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";

import { VEHICLE_DEFINITIONS } from "../../data/vehicles";
import type { PadInput } from "../../input/InputManager";
import type { MenuCommand } from "../../input/GamepadMenuReader";
import type ProgressStore from "../../persistence/ProgressStore";
import type SettingsStore from "../../settings/SettingsStore";
import { SkewButton } from "./controls";
import { Hint, Legend, Prompt, usePrompts } from "../prompts/Prompt";
import { adjust, disarm, focusIndex, moveFocus, pressShortcut } from "./focusNavigation";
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
	input: PadInput;
}

export default function PauseMenu(props: PauseMenuProps) {
	const { open } = useSyncExternalStore(props.store.subscribe, props.store.getState);
	return open ? <OpenMenu {...props} /> : null;
}

function OpenMenu({ store, settings, progress, actions, input }: PauseMenuProps) {
	const { tab, vehicleId, viewedId, place } = useSyncExternalStore(store.subscribe, store.getState);
	const state = useSyncExternalStore(settings.subscribe, settings.getState);
	const rootRef = useRef<HTMLDivElement>(null);
	/** Onde o foco estava em cada aba */
	const places = useRef(new Map<MenuTab, number>());
	const { padId } = useSyncExternalStore(input.device.subscribe, input.device.getState);
	const { device } = usePrompts();
	const vehicle = VEHICLE_DEFINITIONS[vehicleId];

	useEffect(() => {
		const root = rootRef.current!;
		focusPanel(root);
		store.onCommand = (command) => {
			// com o mouse, o contorno do foco não aparece; ao navegar, sim
			root.dataset.input = "keys";
			runCommand(root, store, places.current, actions, command);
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
								store.set({ tab: "Garagem", viewedId: id });
								focusPanel(rootRef.current!, '[aria-pressed="true"]');
							}}
						/>
					)}
					{tab === "Garagem" && (
						<GarageTab
							vehicleId={vehicleId}
							viewedId={viewedId ?? vehicleId}
							onView={(id) => store.set({ viewedId: id })}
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
					{tab === "Controles" && <ControlsTab {...tabProps} store={store} input={input} actions={actions} />}
					{tab === "Testes" && <TestsTab {...tabProps} progress={progress} actions={actions} />}
				</section>
				<footer className="menu-footer">
					{device === "pad" && padId === null ? (
						<p role="status">Controle desconectado. Ligue-o de novo ou use o teclado.</p>
					) : (
						<Legend>
							<Hint of="confirm">Selecionar</Hint>
							<Hint of="back">Voltar ao jogo</Hint>
							<Hint of="tabs">Trocar de aba</Hint>
						</Legend>
					)}
					<SkewButton className="menu-continue" onClick={actions.resume}>
						Continuar
					</SkewButton>
				</footer>
			</div>
		</div>
	);
}

function runCommand(
	root: HTMLElement,
	store: MenuStore,
	places: Map<MenuTab, number>,
	actions: MenuActions,
	command: MenuCommand,
): void {
	const focused = document.activeElement;
	switch (command) {
		case "back":
			if (!disarm(focused)) actions.resume();
			break;
		case "action":
		case "extra":
			pressShortcut(root, command);
			break;
		case "confirm":
			if (focused?.getAttribute("role") === "spinbutton") adjust(focused, 1);
			else if (focused instanceof HTMLElement) focused.click();
			break;
		case "previousTab":
		case "nextTab": {
			const { tab } = store.getState();
			const index = MENU_TABS.indexOf(tab) + (command === "nextTab" ? 1 : -1);
			const next = MENU_TABS[(index + MENU_TABS.length) % MENU_TABS.length];
			places.set(tab, focusIndex(root.querySelector(".menu-panel")!));
			store.set({ tab: next });
			focusPanel(root, "", places.get(next));
			break;
		}
		case "left":
		case "right":
			if (adjust(focused, command === "right" ? 1 : -1)) break;
			selectIfTab(moveFocus(root, command));
			break;
		case "up":
		case "down":
			moveFocus(root, command);
	}
}

/** Leva o foco ao painel recém-aberto, que só entra na tela depois do render */
function focusPanel(root: HTMLElement, which = "", index = -1): void {
	requestAnimationFrame(() => {
		const items = root.querySelectorAll<HTMLElement>(`.menu-panel [data-nav]${which}`);
		// sem lugar lembrado, a opção em uso do primeiro grupo
		const chosen = items[0]?.parentElement?.querySelector<HTMLElement>('[data-nav][aria-pressed="true"]');
		const item = items[index] ?? chosen ?? items[0];
		item?.focus();
		item?.scrollIntoView({ block: "nearest" });
	});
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
			// em telas estreitas a lista rola para o lado
			list.scrollLeft = selected.offsetLeft - (list.clientWidth - selected.offsetWidth) / 2;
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
				<Prompt of="tabs" />
			</span>
		</nav>
	);
}
