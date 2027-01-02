import { createRoot } from "react-dom/client";

import "./menu.css";

import type { VehicleBuild } from "../../data/vehicles/build";
import type { VehicleFigures } from "../../game/garage/figures";
import type { Progress } from "../../game/progress/progress";
import type ProgressStore from "../../persistence/ProgressStore";
import type { Installation } from "../../app/MobilePlatform";
import type { ImageCost } from "../../managers/PerformanceManager";
import type { PadInput } from "../../input/InputManager";
import type SettingsStore from "../../settings/SettingsStore";
import GarageScreen, { GarageControls } from "../garage/GarageScreen";
import { PromptContext } from "../prompts/Prompt";
import MenuStore from "./MenuStore";
import PauseMenu from "./PauseMenu";

/** O que o menu pede ao jogo. As escolhas vão direto ao SettingsStore, e as de pista só valem quando ele fecha */
export interface MenuActions {
	resume(): void;
	resetVehicle(): void;
	goToGarage(): void;
	/** Ganho, compra ou venda; responde false se não deu */
	trade(change: (progress: Progress) => Progress): Promise<boolean>;
	/** Mede o carro montado assim, sem mexer no que está na pista */
	measure(vehicleId: string, build: VehicleBuild): Promise<VehicleFigures>;
	/** Faz o controle vibrar, para sentir a força escolhida */
	testRumble(): void;
	/** Como pôr o jogo na tela inicial do aparelho; null = já está ou não dá */
	installation(): Installation;
	install(): void;
	/** Mede o que a imagem atual custa à placa de vídeo */
	measureImage(): Promise<ImageCost>;
	/** Dirigindo, desliga uma parte do jogo por vez para achar a que pesa neste aparelho */
	findSlowness(): void;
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

/** Monta o menu de pausa e a tela da garagem em `container`; fora de uso, não desenham nada */
export function mountMenu(
	container: HTMLElement,
	settings: SettingsStore,
	progress: ProgressStore,
	actions: MenuActions,
	garage: GarageControls,
	vehicleId: string,
	input: PadInput,
): MountedMenu {
	const store = new MenuStore(vehicleId);
	// o clique que fecha o menu não pode chegar ao jogo, que travaria o ponteiro
	const keepClick = (event: Event) => event.stopPropagation();
	container.addEventListener("click", keepClick);
	// só depois da página pronta: a primeira abertura não espera a fonte nem ela atrasa o jogo
	window.addEventListener("load", preloadFonts, { once: true });
	const root = createRoot(container);
	const props = { store, settings, progress, actions };
	const prompts = { device: input.device, settings };
	root.render(
		<PromptContext value={prompts}>
			<GarageScreen {...props} garage={garage} input={input} />
			<PauseMenu {...props} input={input} />
		</PromptContext>,
	);
	return {
		store,
		dispose() {
			container.removeEventListener("click", keepClick);
			root.unmount();
		},
	};
}
