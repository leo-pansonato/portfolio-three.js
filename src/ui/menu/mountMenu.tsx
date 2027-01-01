import { createRoot } from "react-dom/client";

import "./menu.css";

import type { VehicleParts } from "../../data/vehicles/parts";
import type { TrackId } from "../../data/world/tracks";
import type { VehicleFigures } from "../../game/garage/figures";
import type ProgressStore from "../../persistence/ProgressStore";
import type SettingsStore from "../../settings/SettingsStore";
import MenuStore from "./MenuStore";
import PauseMenu from "./PauseMenu";

/** O que o menu pede ao jogo; as escolhas vão direto ao SettingsStore */
export interface MenuActions {
	resume(): void;
	resetVehicle(): void;
	selectVehicle(id: string): void;
	selectTrack(id: TrackId): void;
	/** Sorteia outra estrada sem fim e vai para ela */
	newRoad(): void;
	/** Compra o que faltar e instala estas peças; responde false se não deu */
	buildCar(vehicleId: string, parts: VehicleParts): Promise<boolean>;
	/** Mede o carro montado com estas peças, sem mexer no que está na pista */
	measure(vehicleId: string, parts: VehicleParts): Promise<VehicleFigures>;
	/** Superaquece os discos de freio e volta ao jogo */
	heatBrakes(): void;
	/** Põe um muro ao lado do carro e volta ao jogo */
	placeBarrier(): void;
	/** Ganho de teste (créditos) */
	earnCredits(credits: number): void;
	/** Mostra as ferramentas de desenvolvimento (endereço com `?dev`) */
	readonly developer: boolean;
	/** Baixa a última medição da página Desempenho */
	exportPerformance(): void;
}

export interface MountedMenu {
	readonly store: MenuStore;
	dispose(): void;
}

function preloadFonts(): void {
	for (const style of ["italic 800", "500"]) void document.fonts.load(`${style} 20px Archivo`);
}

/** Monta o menu de pausa em `container`; fechado, não desenha nada */
export function mountMenu(
	container: HTMLElement,
	settings: SettingsStore,
	progress: ProgressStore,
	actions: MenuActions,
	vehicleId: string,
): MountedMenu {
	const store = new MenuStore(vehicleId);
	// o clique que fecha o menu não pode chegar ao jogo, que travaria o ponteiro
	const keepClick = (event: Event) => event.stopPropagation();
	container.addEventListener("click", keepClick);
	// só depois da página pronta: a primeira abertura não espera a fonte nem ela atrasa o jogo
	window.addEventListener("load", preloadFonts, { once: true });
	const root = createRoot(container);
	root.render(<PauseMenu store={store} settings={settings} progress={progress} actions={actions} />);
	return {
		store,
		dispose() {
			container.removeEventListener("click", keepClick);
			root.unmount();
		},
	};
}
