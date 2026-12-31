import type { ProgressRecord } from "./progressRecord";
import type { ProgressStorage } from "./ProgressStorage";

/** Guarda só até a página fechar: para quando o navegador não deixa gravar ou outra aba já grava */
export default class MemoryStorage implements ProgressStorage {
	private readonly applied = new Set<string>();

	constructor(
		private current: unknown = undefined,
		private previous: unknown = undefined,
	) {}

	read(): Promise<{ current: unknown; previous: unknown }> {
		return Promise.resolve({ current: this.current, previous: this.previous });
	}

	write(record: ProgressRecord, transactionId?: string): Promise<boolean> {
		if (transactionId !== undefined) {
			if (this.applied.has(transactionId)) return Promise.resolve(false);
			this.applied.add(transactionId);
		}
		this.previous = this.current;
		this.current = record;
		return Promise.resolve(true);
	}
}
