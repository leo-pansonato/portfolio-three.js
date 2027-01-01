/**
 * - `away`: o jogador está em outro lugar;
 * - `details`: a câmera passeia pelo carro em uso;
 * - `choosing`: escolhendo carro e saída;
 * - `leaving`: ao volante, a caminho do portão.
 */
export type GaragePhase = "away" | "details" | "choosing" | "leaving";

export interface GarageState {
	readonly phase: GaragePhase;
	/** Id do carro de cada vaga; null = vaga livre */
	readonly bays: readonly (string | null)[];
	/** Vaga diante da câmera */
	readonly focus: number;
}

/** O que a tela da garagem mostra */
export default class GarageStore {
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
