import { EMPTY_PROGRESS, NEW_CAR, parseProgress, Progress } from "../game/progress/progress";

/** Formato atual do que é guardado e exportado; ao mudá-lo, some 1 e acrescente a conversão */
export const PROGRESS_VERSION = 7;

/** Leva o progresso da versão do índice + 1 para a seguinte: a posição 0 converte da 1 para a 2 */
export type Conversion = (old: unknown) => unknown;
const CONVERSIONS: readonly Conversion[] = [
	// 2: melhores corridas
	(old) => ({ ...(old as object), runs: EMPTY_PROGRESS.runs }),
	// 3: peças de cada carro
	(old) => {
		const { cars, ...rest } = old as { cars: Record<string, object> };
		const upgraded = Object.entries(cars).map(([id, car]) => [id, { ...NEW_CAR, ...car }]);
		return { ...rest, cars: Object.fromEntries(upgraded) as unknown };
	},
	// 4: carros comprados. Quem já jogava fica com todos os que dirigiu, e o mais rodado é o primeiro
	(old) => {
		const { cars } = old as { cars: Record<string, { distance: number }> };
		return { ...(old as object), garage: Object.keys(cars).sort((a, b) => cars[b].distance - cars[a].distance) };
	},
	// 5: corridas separadas por classe. Não se sabe com que peças as antigas foram feitas: ficam à parte
	(old) => {
		const { runs } = old as { runs: Record<string, object[]> };
		const marked = Object.entries(runs).map(([mode, best]) => [mode, best.map((run) => ({ ...run, index: null }))]);
		return { ...(old as object), runs: Object.fromEntries(marked) as unknown };
	},
	// 6: ajustes de cada carro. A leitura completa os que faltam
	(old) => old,
	// 7: peças separadas, com os mesmos efeitos e preços somados: quem tinha uma fica com todas as que saíram dela
	(old) => {
		const { cars, ...rest } = old as { cars: Record<string, StoredCar> };
		const split = Object.entries(cars).map(([id, car]) => [
			id,
			{
				...car,
				owned: splitParts(car.owned),
				installed: splitParts(car.installed),
				setups: car.setups?.map((setup) => ({
					...setup,
					frontHeight: setup?.rideHeight,
					rearHeight: setup?.rideHeight,
				})),
			},
		]);
		return { ...rest, cars: Object.fromEntries(split) as unknown };
	},
];

/** Carro até a versão 6 */
interface StoredCar {
	readonly owned: Record<string, unknown>;
	readonly installed: Record<string, unknown>;
	readonly setups?: readonly (Record<string, unknown> | null)[];
}

/** De que peça da versão 6 cada uma das novas saiu */
const SPLIT_FROM = {
	exhaust: "engine",
	turbo: "engine",
	frontBar: "suspension",
	rearBar: "suspension",
	differential: "transmission",
	frontAero: "aerodynamics",
	rearAero: "aerodynamics",
} as const;

function splitParts({ aerodynamics, ...parts }: Record<string, unknown>): Record<string, unknown> {
	const old = { ...parts, aerodynamics } as Record<string, unknown>;
	const added = Object.entries(SPLIT_FROM).map(([kind, source]) => [kind, old[source]]);
	return { ...parts, ...(Object.fromEntries(added.filter(([, value]) => value !== undefined)) as object) };
}

export interface ProgressRecord {
	readonly version: number;
	/** Data e hora da gravação (ISO 8601) */
	readonly savedAt: string;
	readonly progress: Progress;
}

export type OpenedRecord =
	| { readonly state: "bom"; readonly progress: Progress }
	/** Nada guardado, dado danificado ou gravado por um jogo mais novo que este */
	| { readonly state: "vazio" | "danificado" | "versao-nova" };

export function createRecord(progress: Progress): ProgressRecord {
	return { version: PROGRESS_VERSION, savedAt: new Date().toISOString(), progress };
}

/** Confere um registro e o converte, versão a versão, até a atual */
export function openRecord(value: unknown, conversions = CONVERSIONS, current = PROGRESS_VERSION): OpenedRecord {
	if (value === undefined) return { state: "vazio" };
	const { version, progress } = (value ?? {}) as Partial<Record<keyof ProgressRecord, unknown>>;
	if (!Number.isInteger(version) || (version as number) < 1) return { state: "danificado" };
	if ((version as number) > current) return { state: "versao-nova" };
	try {
		let data = progress;
		for (let from = version as number; from < current; from++) data = conversions[from - 1](data);
		const parsed = parseProgress(data);
		return parsed ? { state: "bom", progress: parsed } : { state: "danificado" };
	} catch {
		return { state: "danificado" };
	}
}

/** Registro a partir do texto de um arquivo exportado */
export function openFile(text: string): OpenedRecord {
	try {
		return openRecord(JSON.parse(text) as unknown);
	} catch {
		return { state: "danificado" };
	}
}
