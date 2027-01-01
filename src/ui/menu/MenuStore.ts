import { GARAGE, PlaceId } from "../../data/world/tracks";
import type { MenuCommand } from "../../input/GamepadMenuReader";

export const MENU_TABS = [
	"Jogo",
	"Garagem",
	"Direção",
	"Câmera",
	"Interface",
	"Vídeo",
	"Som",
	"Controles",
	"Testes",
] as const;
export type MenuTab = (typeof MENU_TABS)[number];

export interface MenuState {
	readonly open: boolean;
	readonly tab: MenuTab;
	/** Veículo em uso, no catálogo */
	readonly vehicleId: string;
	/** Carro aberto na aba Garagem; null = o que está em uso */
	readonly viewedId: string | null;
	/** Lugar em que o jogador está */
	readonly place: PlaceId;
}

/** Estado do menu de pausa e o canal por onde chegam os comandos de teclado e controle */
export default class MenuStore {
	/** Tratado por quem está na tela; null com o menu fechado */
	onCommand: ((command: MenuCommand) => void) | null = null;
	/** Quem está esperando uma tecla fica com os comandos no lugar da tela */
	intercept: ((command: MenuCommand) => void) | null = null;

	private state: MenuState;
	private listeners: (() => void)[] = [];

	constructor(vehicleId: string) {
		this.state = { open: false, tab: "Jogo", vehicleId, viewedId: null, place: GARAGE };
	}

	readonly getState = (): MenuState => this.state;

	readonly subscribe = (listener: () => void): (() => void) => {
		this.listeners.push(listener);
		return () => {
			this.listeners = this.listeners.filter((other) => other !== listener);
		};
	};

	readonly command = (command: MenuCommand): void => (this.intercept ?? this.onCommand)?.(command);

	set(change: Partial<MenuState>): void {
		this.state = { ...this.state, ...change };
		for (const listener of this.listeners) listener();
	}
}
