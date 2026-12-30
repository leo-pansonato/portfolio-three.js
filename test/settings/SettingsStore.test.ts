import { describe, expect, it, vi } from "vitest";
import SettingsStore from "../../src/settings/SettingsStore";
import { DEFAULT_SETTINGS } from "../../src/settings/settings";

function memory(initial: Record<string, string> = {}) {
	const data = new Map(Object.entries(initial));
	return {
		data,
		getItem: (key: string) => data.get(key) ?? null,
		setItem: (key: string, value: string) => void data.set(key, value),
		removeItem: (key: string) => void data.delete(key),
	};
}

const saved = (settings: unknown, version = 1) => memory({ configuracoes: JSON.stringify({ version, settings }) });

describe("SettingsStore", () => {
	it("o que foi escolhido volta na próxima visita, separado por carro", () => {
		const storage = memory();
		const first = new SettingsStore(storage);
		first.setVehicle("bmw_f82", { stability: "off", abs: false, transmission: "manual" });
		first.set("audio", { engine: 0.4 });
		first.set("keys", { handbrake: "x" });
		first.set("counterSteer", { speed: 1.5 });

		const next = new SettingsStore(storage).getState();
		expect(next.vehicles.bmw_f82).toEqual({
			...DEFAULT_SETTINGS.vehicles.bmw_f82,
			abs: false,
			stability: "off",
			transmission: "manual",
		});
		expect(next.counterSteer).toEqual({ ...DEFAULT_SETTINGS.counterSteer, speed: 1.5 });
		expect(next.vehicles.mercedes_g63).toEqual(DEFAULT_SETTINGS.vehicles.mercedes_g63);
		expect(next.audio).toEqual({ ...DEFAULT_SETTINGS.audio, engine: 0.4 });
		expect(next.keys).toEqual({ handbrake: "x" });
	});

	it("valor inválido volta ao padrão sem perder os bons", () => {
		const { getState } = new SettingsStore(
			saved({
				game: { vehicleId: "fusca", speedUnit: "mph", devMode: "sim" },
				audio: { master: 7, engine: 0.2, surface: null },
				camera: 3,
				counterSteer: { strength: 3, speed: 0.5, authority: "x" },
				keys: { throttle: "i", brake: "i", left: 4, inventado: "z" },
				vehicles: { bmw_f82: { stability: "turbo", abs: false, transmission: 3 }, fusca: { abs: false } },
			}),
		);
		const state = getState();
		expect(state.game).toEqual({ vehicleId: "bmw_f82", speedUnit: "mph", devMode: false });
		expect(state.audio).toEqual({ muted: false, master: 1, engine: 0.2, surface: 1 });
		expect(state.camera).toEqual(DEFAULT_SETTINGS.camera);
		expect(state.counterSteer).toEqual({ ...DEFAULT_SETTINGS.counterSteer, speed: 0.5 });
		expect(state.keys).toEqual({ throttle: "i" });
		expect(state.vehicles.bmw_f82).toMatchObject({ stability: "normal", abs: false, transmission: "automatic" });
		expect(Object.keys(state.vehicles)).not.toContain("fusca");
	});

	it("texto corrompido ou de outra versão dá o padrão", () => {
		expect(new SettingsStore(memory({ configuracoes: "{oi" })).getState()).toEqual(DEFAULT_SETTINGS);
		expect(new SettingsStore(saved({ audio: { master: 0 } }, 99)).getState()).toEqual(DEFAULT_SETTINGS);
	});

	it("aproveita o modo de desenvolvimento guardado antes deste módulo", () => {
		const storage = memory({ devMode: "true" });
		expect(new SettingsStore(storage).getState().game.devMode).toBe(true);
		expect(storage.data.has("devMode")).toBe(false);
	});

	it("com o armazenamento bloqueado, funciona até a página fechar", () => {
		const blocked = () => {
			throw new Error("bloqueado");
		};
		const store = new SettingsStore({ getItem: blocked, setItem: blocked, removeItem: blocked });
		store.set("audio", { master: 0.5 });
		expect(store.getState().audio.master).toBe(0.5);
	});

	it("avisa uma vez por mudança, com o antes e o depois; igual não avisa", () => {
		const store = new SettingsStore(null);
		const listener = vi.fn();
		store.subscribe(listener);
		store.set("audio", { master: 1 });
		store.setVehicle("bmw_f82", { abs: true });
		expect(listener).not.toHaveBeenCalled();
		store.set("audio", { master: 0.3 });
		expect(listener).toHaveBeenCalledOnce();
		const [now, before] = listener.mock.calls[0];
		expect([before.audio.master, now.audio.master]).toEqual([1, 0.3]);
		expect(now.graphics).toBe(before.graphics);
	});

	it("restaura só as seções pedidas", () => {
		const store = new SettingsStore(null);
		store.set("audio", { master: 0.3 });
		store.set("graphics", { quality: "alta" });
		store.restore("audio");
		expect(store.getState().audio).toEqual(DEFAULT_SETTINGS.audio);
		expect(store.getState().graphics.quality).toBe("alta");
	});
});
