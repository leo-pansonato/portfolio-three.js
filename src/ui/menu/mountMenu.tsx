import { createRoot } from "react-dom/client";

import "./menu.css";

import type { VehicleBuild } from "../../data/vehicles/build";
import type { LandscapeId } from "../../data/biomes/biomes";
import type { TrackId } from "../../data/world/tracks";
import type { VehicleFigures } from "../../game/garage/figures";
import type { Progress } from "../../game/progress/progress";
import type ProgressStore from "../../persistence/ProgressStore";
import type { Installation } from "../../app/MobilePlatform";
import type { ImageCost } from "../../managers/PerformanceManager";
import type { StructureKind } from "../../world/structures/Structures";
import type { Stunt } from "../../vehicle/stunts";
import type { PadInput } from "../../input/InputManager";
import type SettingsStore from "../../settings/SettingsStore";
import GarageScreen, { GarageControls } from "../garage/GarageScreen";
import { PromptContext } from "../prompts/Prompt";
import MenuStore from "./MenuStore";
import PauseMenu from "./PauseMenu";

/** O que o menu pede ao jogo; as escolhas vão direto ao SettingsStore */
export interface MenuActions {
	resume(): void;
	resetVehicle(): void;
	selectVehicle(id: string): void;
	selectTrack(id: TrackId): void;
	goToGarage(): void;
	/** Abre a tunagem de um carro do jogador, na garagem */
	tuneCar(vehicleId: string): void;
	selectLandscape(id: LandscapeId): void;
	/** Sorteia outra estrada sem fim e vai para ela */
	newRoad(): void;
	/** Ganho, compra ou venda; responde false se não deu */
	trade(change: (progress: Progress) => Progress): Promise<boolean>;
	/** Mede o carro montado assim, sem mexer no que está na pista */
	measure(vehicleId: string, build: VehicleBuild): Promise<VehicleFigures>;
	/** Superaquece os discos de freio e volta ao jogo */
	heatBrakes(): void;
	/** Põe um muro ao lado do carro e volta ao jogo */
	placeBarrier(): void;
	/** Solta o carro do alto ou o faz capotar, e volta ao jogo */
	stunt(kind: Stunt): void;
	/** Leva o carro para perto da próxima ponte ou do próximo túnel e volta ao jogo */
	visit(kind: StructureKind): void;
	/** Faz o controle vibrar, para sentir a força escolhida */
	testRumble(): void;
	/** Como pôr o jogo na tela inicial do aparelho; null = já está ou não dá */
	installation(): Installation;
	install(): void;
	/** Mede o que a imagem atual custa à placa de vídeo */
	measureImage(): Promise<ImageCost>;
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
