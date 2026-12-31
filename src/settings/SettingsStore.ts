import { VehicleParts } from "../data/vehicles/parts";
import { VehicleSettings } from "../vehicle/VehicleSettings";
import { DEFAULT_SETTINGS, GameSettings, parseSettings } from "./settings";

const STORAGE_KEY = "configuracoes";
/** Muda quando o formato guardado deixar de ser compatível: o de outra versão é ignorado */
const VERSION = 1;

export type SettingsListener = (now: GameSettings, before: GameSettings) => void;

/**
 * Fonte única das escolhas do jogador: valida ao ler, avisa quem assinou e grava no navegador a cada mudança.
 * Se o armazenamento estiver bloqueado ou cheio, tudo funciona, mas só até a página fechar.
 */
export default class SettingsStore {
	private state: GameSettings;
	private listeners: SettingsListener[] = [];

	/** @param storage null = sem gravação */
	constructor(private readonly storage: Pick<Storage, "getItem" | "setItem"> | null) {
		this.state = this.read();
	}

	/** Armazenamento do navegador; o simples acesso pode falhar com cookies bloqueados */
	static forBrowser(): SettingsStore {
		try {
			return new SettingsStore(window.localStorage);
		} catch {
			return new SettingsStore(null);
		}
	}

	readonly getState = (): GameSettings => this.state;

	readonly subscribe = (listener: SettingsListener): (() => void) => {
		this.listeners.push(listener);
		return () => {
			this.listeners = this.listeners.filter((other) => other !== listener);
		};
	};

	/** Muda valores de uma seção; só avisa e grava se algo mudou mesmo */
	set<K extends keyof GameSettings>(section: K, change: Partial<GameSettings[K]>): void {
		const current = this.state[section];
		const names = Object.keys(change) as (keyof GameSettings[K])[];
		if (names.every((name) => change[name] === current[name])) return;
		this.replace({ ...this.state, [section]: { ...current, ...change } });
	}

	/** Muda a eletrônica ou o câmbio de um carro */
	setVehicle(vehicleId: string, change: Partial<VehicleSettings>): void {
		const current = this.state.vehicles[vehicleId];
		const names = Object.keys(change) as (keyof VehicleSettings)[];
		if (names.every((name) => change[name] === current[name])) return;
		this.set("vehicles", { [vehicleId]: { ...current, ...change } });
	}

	/** Muda peças da aba Testes num carro */
	setTestParts(vehicleId: string, change: Partial<VehicleParts>): void {
		const { parts } = this.state.tests;
		this.set("tests", { parts: { ...parts, [vehicleId]: { ...parts[vehicleId], ...change } } });
	}

	/** Volta seções inteiras ao padrão */
	restore(...sections: (keyof GameSettings)[]): void {
		const next = { ...this.state };
		for (const name of sections) Object.assign(next, { [name]: DEFAULT_SETTINGS[name] });
		this.replace(next);
	}

	private replace(next: GameSettings): void {
		const before = this.state;
		this.state = next;
		this.write();
		for (const listener of this.listeners) listener(next, before);
	}

	private read(): GameSettings {
		try {
			const text = this.storage?.getItem(STORAGE_KEY);
			if (!text) return DEFAULT_SETTINGS;
			const saved = JSON.parse(text) as { version?: unknown; settings?: unknown } | null;
			return parseSettings(saved?.version === VERSION ? saved.settings : null);
		} catch {
			return DEFAULT_SETTINGS;
		}
	}

	private write(): void {
		try {
			this.storage?.setItem(STORAGE_KEY, JSON.stringify({ version: VERSION, settings: this.state }));
		} catch {
			// cheio ou bloqueado: a escolha vale até a página fechar
		}
	}
}
