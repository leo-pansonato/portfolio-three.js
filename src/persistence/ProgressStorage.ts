import type { ProgressRecord } from "./progressRecord";

/** Onde o progresso fica guardado: o registro atual, uma cópia do anterior e as transações já aplicadas */
export interface ProgressStorage {
	/** Registros como estão guardados, sem conferir; `undefined` = nunca gravado */
	read(): Promise<{ current: unknown; previous: unknown }>;
	/**
	 * Guarda o registro e passa o atual para a cópia, tudo ou nada.
	 * @param transactionId com ele, o registro só entra se essa transação ainda não entrou
	 * @returns false se a transação já tinha sido aplicada
	 */
	write(record: ProgressRecord, transactionId?: string): Promise<boolean>;
}
