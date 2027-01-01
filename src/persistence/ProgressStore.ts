import { addDistance, earn, EMPTY_PROGRESS, Progress } from "../game/progress/progress";
import type { ClaimWriter } from "./claimWriter";
import MemoryStorage from "./MemoryStorage";
import { createRecord, openRecord } from "./progressRecord";
import type { ProgressStorage } from "./ProgressStorage";

/** Tempo dirigindo entre duas gravações da distância (s) */
const DRIVE_SAVE_INTERVAL = 30;

export type ProgressStatus =
	| "carregando"
	| "salvo"
	/** Voltou à cópia anterior porque o registro atual estava danificado */
	| "recuperado"
	/** A última gravação falhou; a próxima tenta de novo */
	| "falhou"
	/** Nos demais, nada é gravado e o que se ganha vale só até a página fechar */
	| "outra-aba"
	| "sem-armazenamento"
	| "danificado"
	| "versao-nova";

export interface ProgressState {
	readonly status: ProgressStatus;
	readonly progress: Progress;
}

/**
 * Fonte única do progresso do jogador. As gravações andam em fila, e o progresso só muda depois de guardado.
 * Um dado que não abre nunca é sobrescrito sem o jogador pedir.
 */
export default class ProgressStore {
	private state: ProgressState = { status: "carregando", progress: EMPTY_PROGRESS };
	private listeners: (() => void)[] = [];
	/** Onde grava agora: o disco, ou a memória quando ele não pode ser usado */
	private storage: ProgressStorage = new MemoryStorage();
	private queue: Promise<unknown>;
	/** Distância ainda fora do progresso, por carro (m), e há quanto tempo (s) */
	private pending: Record<string, number> = {};
	/** Créditos do passeio ainda fora do progresso */
	private pendingCredits = 0;
	private unsavedTime = 0;
	/** O progresso em memória tem distância ou passeio que não foi gravado */
	private unsaved = false;

	constructor(
		private readonly disk: ProgressStorage,
		claimWriter: ClaimWriter,
	) {
		this.queue = claimWriter(() => void this.enqueue(() => this.load(true))).then((writer) => this.load(writer));
	}

	readonly getState = (): ProgressState => this.state;

	readonly subscribe = (listener: () => void): (() => void) => {
		this.listeners.push(listener);
		return () => {
			this.listeners = this.listeners.filter((other) => other !== listener);
		};
	};

	/** Resolve quando tudo o que foi pedido até aqui terminou */
	async settled(): Promise<void> {
		await this.queue;
	}

	/**
	 * Ganho ou compra: guarda a mudança junto com o identificador, e repetir o mesmo não muda nada.
	 * Uma mudança que devolve o mesmo progresso foi recusada, e não grava.
	 * @param transactionId único por ganho ou compra
	 * @returns true se a mudança entrou agora
	 */
	commit(transactionId: string, change: (progress: Progress) => Progress): Promise<boolean> {
		return this.enqueue(() => this.write(change, transactionId));
	}

	/** Soma distância ao carro, sem alocar, e grava de tempos em tempos (m, s) */
	drive(vehicleId: string, meters: number, deltaTime: number): void {
		if (meters <= 0) return;
		this.pending[vehicleId] = (this.pending[vehicleId] ?? 0) + meters;
		this.unsavedTime += deltaTime;
		if (this.unsavedTime >= DRIVE_SAVE_INTERVAL) this.save();
	}

	/**
	 * Ganho contínuo do passeio: se a gravação falhar, continua na memória e vai na próxima.
	 * @returns o saldo depois dele
	 */
	async earnDriving(credits: number): Promise<number> {
		this.pendingCredits += credits;
		this.save();
		await this.queue;
		return this.state.progress.credits;
	}

	/** Grava o que andou e ganhou dirigindo desde a última vez */
	save(): void {
		this.unsavedTime = 0;
		void this.enqueue(() => {
			this.collectDriving();
			return this.unsaved && this.write((progress) => progress);
		});
	}

	/** Conteúdo do arquivo de exportação */
	export(): string {
		return JSON.stringify(createRecord(this.withPending()), null, "\t");
	}

	/** Um arquivo importado entraria no lugar do progresso */
	get canImport(): boolean {
		const { status } = this.state;
		return status !== "carregando" && status !== "outra-aba" && status !== "versao-nova";
	}

	/** Troca o progresso pelo importado; o atual fica na cópia anterior até a próxima gravação */
	import(progress: Progress): Promise<boolean> {
		return this.enqueue(() => {
			if (!this.canImport) return false;
			if (this.state.status === "danificado") this.storage = this.disk;
			this.pending = {};
			this.pendingCredits = 0;
			return this.write(() => progress);
		});
	}

	private async load(writer: boolean): Promise<void> {
		let stored;
		try {
			stored = await this.disk.read();
		} catch {
			this.update("sem-armazenamento", this.state.progress);
			return;
		}
		const current = openRecord(stored.current);
		const previous = openRecord(stored.previous);
		const opened = current.state === "danificado" || current.state === "vazio" ? previous : current;
		const progress = opened.state === "bom" ? opened.progress : EMPTY_PROGRESS;
		let status: ProgressStatus = "salvo";
		if (current.state === "versao-nova") status = "versao-nova";
		else if (opened.state === "bom") status = current.state === "bom" ? "salvo" : "recuperado";
		else if (current.state !== "vazio" || previous.state !== "vazio") status = "danificado";

		const usable = status === "salvo" || status === "recuperado";
		if (!writer && status !== "versao-nova") status = "outra-aba";
		this.storage = usable && writer ? this.disk : new MemoryStorage();
		this.unsaved = false;
		this.update(status, progress);
	}

	private async write(change: (progress: Progress) => Progress, transactionId?: string): Promise<boolean> {
		this.collectDriving();
		const progress = change(this.state.progress);
		if (transactionId !== undefined && progress === this.state.progress) return false;
		const { status } = this.state;
		const onDisk = this.storage === this.disk;
		try {
			if (!(await this.storage.write(createRecord(progress), transactionId))) return false;
		} catch {
			this.update(onDisk ? "falhou" : status, this.state.progress);
			return false;
		}
		this.unsaved = false;
		this.update(onDisk ? "salvo" : status, progress);
		return true;
	}

	private withPending(): Progress {
		let { progress } = this.state;
		for (const [id, meters] of Object.entries(this.pending)) progress = addDistance(progress, id, meters);
		return this.pendingCredits > 0 ? earn(progress, this.pendingCredits) : progress;
	}

	/** Passa a distância e o passeio acumulados para o progresso. Só dentro da fila: fora dela, uma gravação em curso os perderia. */
	private collectDriving(): void {
		const progress = this.withPending();
		if (progress === this.state.progress) return;
		this.pending = {};
		this.pendingCredits = 0;
		this.unsaved = true;
		this.update(this.state.status, progress);
	}

	private enqueue<T>(task: () => T | Promise<T>): Promise<T> {
		const next = this.queue.then(task);
		this.queue = next.catch(() => {});
		return next;
	}

	private update(status: ProgressStatus, progress: Progress): void {
		this.state = { status, progress };
		for (const listener of this.listeners) listener();
	}
}
