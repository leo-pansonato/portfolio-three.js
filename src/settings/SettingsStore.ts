import { VehicleSettings } from "../vehicle/VehicleSettings";
import { DEFAULT_SETTINGS, GameSettings, parseSettings } from "./settings";

const STORAGE_KEY = "configuracoes";
/**
 * Formato guardado; o de uma versão mais nova é ignorado.
 * 2: as setas viraram a direção padrão no toque. Na 1, o deslize gravado era quase sempre só o padrão da época.
 */
const VERSION = 2;

export type SettingsListener = (now: GameSettings, before: GameSettings) => void;

/**
 * Fonte única das escolhas do jogador: valida ao ler, avisa quem assinou e grava no navegador a cada mudança.
 * Se o armazenamento estiver bloqueado ou cheio, tudo funciona, mas só até a página fechar.
 */
export default class SettingsStore {
	private state: GameSettings;
	private listeners: SettingsListener[] = [];

	/**
	 * @param storage null = sem gravação
	 * @param defaults escolhas de quem ainda não fez nenhuma; mudam com o aparelho
	 */
	constructor(
		private readonly storage: Pick<Storage, "getItem" | "setItem"> | null,
		private readonly defaults: GameSettings = DEFAULT_SETTINGS,
	) {
		this.state = this.read();
	}

	/** Armazenamento do navegador; o simples acesso pode falhar com cookies bloqueados */
	static forBrowser(defaults: GameSettings): SettingsStore {
		try {
			return new SettingsStore(window.localStorage, defaults);
		} catch {
			return new SettingsStore(null, defaults);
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

	/** Volta seções inteiras ao padrão */
	restore(...sections: (keyof GameSettings)[]): void {
		const next = { ...this.state };
		for (const name of sections) Object.assign(next, { [name]: this.defaults[name] });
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
			if (!text) return this.defaults;
			const saved = JSON.parse(text) as { version?: unknown; settings?: unknown } | null;
			if (saved?.version !== VERSION && saved?.version !== 1) return this.defaults;
			const settings = parseSettings(saved.settings);
			if (saved.version === 1 && settings.touch.scheme === "arrastar")
				Object.assign(settings, { touch: { ...settings.touch, scheme: this.defaults.touch.scheme } });
			// guardado num celular antes de o jogo ter controles de toque: a qualidade não foi escolhida para ele
			const isOld = this.defaults !== DEFAULT_SETTINGS && !("touch" in Object(saved.settings));
			return isOld ? { ...settings, graphics: this.defaults.graphics } : settings;
		} catch {
			return this.defaults;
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
