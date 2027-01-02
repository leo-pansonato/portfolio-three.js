import type { MenuCommand } from "../input/GamepadMenuReader";

/**
 * - `away`: o jogador está em outro lugar;
 * - `details`: a abertura do jogo, com a câmera passeando pelo carro em uso;
 * - `choosing`: escolhendo carro e saída;
 * - `tuning`: mudando as peças e os ajustes do carro em uso;
 * - `leaving`: ao volante, a caminho do portão.
 */
export type GaragePhase = "away" | "details" | "choosing" | "tuning" | "leaving";

export interface GarageState {
	readonly phase: GaragePhase;
	/** Id do carro de cada vaga; null = vaga livre */
	readonly bays: readonly (string | null)[];
	/** Vaga diante da câmera */
	readonly focus: number;
}

/** O que a tela da garagem mostra */
export default class GarageStore {
	/** Comandos do teclado e do controle para os botões da tela: a da escolha ou a da tunagem; null sem nenhuma */
	onCommand: ((command: MenuCommand) => void) | null = null;

	private state: GarageState = { phase: "away", bays: [], focus: 0 };
	private listeners: (() => void)[] = [];

	readonly getState = (): GarageState => this.state;

	readonly subscribe = (listener: () => void): (() => void) => {
		this.listeners.push(listener);
		return () => {
			this.listeners = this.listeners.filter((other) => other !== listener);
		};
	};

	set(change: Partial<GarageState>): void {
		this.state = { ...this.state, ...change };
		for (const listener of this.listeners) listener();
	}
}
