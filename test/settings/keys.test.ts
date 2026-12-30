import { describe, expect, it } from "vitest";
import { DEFAULT_INPUT_BINDINGS } from "../../src/input/InputBindings";
import { assignKey, isAssignable, keyLabel, resolveKeys } from "../../src/settings/keys";
import { BoundControl, GameSettings } from "../../src/settings/settings";

const usedBy = (chosen: GameSettings["keys"], key: string) => {
	const keys = resolveKeys(chosen);
	return (Object.keys(keys) as BoundControl[]).filter((control) => keys[control].includes(key));
};

describe("troca de teclas", () => {
	it("a escolhida substitui as do padrão, e o resto não muda", () => {
		const keys = resolveKeys(assignKey({}, "throttle", "i"));
		expect(keys.throttle).toEqual(["i"]);
		expect(keys.brake).toEqual(DEFAULT_INPUT_BINDINGS.keys.brake);
	});

	it("quem perde a única tecla fica com a que o outro largou", () => {
		const chosen = assignKey({}, "handbrake", "b"); // B era do ABS
		expect(chosen).toEqual({ handbrake: "b", toggleAbs: " " });
	});

	it("quem tinha duas fica com a outra", () => {
		const chosen = assignKey({}, "handbrake", "w");
		expect(chosen).toEqual({ handbrake: "w", throttle: "arrowup" });
	});

	it("comando criado depois da escolha não divide a tecla que o jogador já usava", () => {
		// quem pôs o freio de mão no E antes de existir a troca de marcha
		const chosen: GameSettings["keys"] = { handbrake: "e" };
		expect(usedBy(chosen, "e")).toEqual(["handbrake"]);
		expect(resolveKeys(chosen).shiftUp).toEqual([]);
		expect(assignKey(chosen, "shiftUp", "x")).toEqual({ handbrake: "e", shiftUp: "x" });
		// tomar a única tecla de outro sem ter uma para devolver o deixa sem tecla, não com uma inválida
		expect(assignKey(chosen, "shiftUp", "r")).toEqual({ handbrake: "e", shiftUp: "r" });
	});

	it("depois de muitas trocas, nenhuma tecla serve a dois comandos nem falta a algum", () => {
		let chosen: GameSettings["keys"] = {};
		const swaps: [BoundControl, string][] = [
			["throttle", "b"],
			["handbrake", "arrowup"],
			["toggleAbs", "w"],
			["throttle", "w"],
			["left", "d"],
			["cycleCamera", "a"],
		];
		for (const [control, key] of swaps) {
			chosen = assignKey(chosen, control, key);
			expect(usedBy(chosen, key)).toEqual([control]);
		}
		const all = Object.entries(resolveKeys(chosen)).filter(([control]) => control !== "resetCamera");
		for (const [, keys] of all) for (const key of keys) expect(usedBy(chosen, key)).toHaveLength(1);
		expect(all.every(([, keys]) => keys.length > 0)).toBe(true);
	});

	it("recusa as teclas do menu e do navegador, e dá nome às sem letra", () => {
		expect(["escape", "enter", "tab", "f2", "f11", ""].some(isAssignable)).toBe(false);
		expect(["f", " ", "shift", "arrowup", "ç"].every(isAssignable)).toBe(true);
		expect([" ", "arrowup", "ç"].map(keyLabel)).toEqual(["Espaço", "↑", "Ç"]);
	});
});
