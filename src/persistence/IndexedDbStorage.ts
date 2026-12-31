import type { ProgressRecord } from "./progressRecord";
import type { ProgressStorage } from "./ProgressStorage";

const DATABASE = "progresso";
const STATES = "estado";
const TRANSACTIONS = "transacoes";
const CURRENT = "atual";
const PREVIOUS = "anterior";

/** Progresso no IndexedDB. Uma gravação só vale no evento `complete`: até lá, uma falha desfaz tudo. */
export default class IndexedDbStorage implements ProgressStorage {
	private database: Promise<IDBDatabase> | null = null;
	private persistRequested = false;

	async read(): Promise<{ current: unknown; previous: unknown }> {
		const states = (await this.open()).transaction(STATES).objectStore(STATES);
		const [current, previous] = await Promise.all([result(states.get(CURRENT)), result(states.get(PREVIOUS))]);
		return { current, previous };
	}

	async write(record: ProgressRecord, transactionId?: string): Promise<boolean> {
		// "strict": um crédito ganho não pode sumir se a energia cair logo depois
		const options = { durability: transactionId === undefined ? "default" : "strict" } as const;
		const transaction = (await this.open()).transaction([STATES, TRANSACTIONS], "readwrite", options);
		const states = transaction.objectStore(STATES);
		const transactions = transaction.objectStore(TRANSACTIONS);
		let applied = true;
		const save = () => {
			const current = states.get(CURRENT);
			current.onsuccess = () => {
				if (current.result !== undefined) states.put(current.result, PREVIOUS);
				states.put(record, CURRENT);
			};
		};
		if (transactionId === undefined) save();
		else {
			const seen = transactions.getKey(transactionId);
			seen.onsuccess = () => {
				applied = seen.result === undefined;
				if (!applied) return;
				transactions.add(record.savedAt, transactionId);
				save();
			};
		}
		await new Promise<void>((resolve, reject) => {
			transaction.oncomplete = () => resolve();
			transaction.onabort = () => reject(transaction.error ?? new Error("Gravação desfeita"));
		});
		if (transactionId !== undefined && applied) this.keepForever();
		return applied;
	}

	/** Com algo de valor guardado, pede ao navegador que não apague estes dados para liberar espaço */
	private keepForever(): void {
		if (this.persistRequested) return;
		this.persistRequested = true;
		// inexistente fora de HTTPS; recusado, tudo segue igual
		void (navigator.storage as StorageManager | undefined)?.persist().catch(() => {});
	}

	private open(): Promise<IDBDatabase> {
		this.database ??= new Promise<IDBDatabase>((resolve, reject) => {
			const request = indexedDB.open(DATABASE, 1);
			request.onupgradeneeded = () => {
				request.result.createObjectStore(STATES);
				request.result.createObjectStore(TRANSACTIONS);
			};
			request.onsuccess = () => {
				const database = request.result;
				const forget = () => (this.database = null);
				// outra aba, mais nova, precisa mudar o formato do banco
				database.onversionchange = () => {
					database.close();
					forget();
				};
				database.onclose = forget;
				resolve(database);
			};
			request.onerror = () => {
				this.database = null;
				reject(request.error ?? new Error("Banco indisponível"));
			};
		});
		return this.database;
	}
}

function result<T>(request: IDBRequest<T>): Promise<T> {
	return new Promise((resolve, reject) => {
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error ?? new Error("Leitura recusada"));
	});
}
