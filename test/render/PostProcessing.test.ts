import { describe, expect, it } from "vitest";
import { readPostSettings } from "../../src/render/PostProcessing";

describe("PostProcessing — parâmetros da URL", () => {
	it("ligado e sem escolha de qualidade por padrão; ?post=0 desliga; qualidade inválida é ignorada", () => {
		expect(readPostSettings("")).toEqual({ enabled: true, quality: null });
		expect(readPostSettings("?post=0")).toEqual({ enabled: false, quality: null });
		expect(readPostSettings("?quality=alta")).toEqual({ enabled: true, quality: "alta" });
		expect(readPostSettings("?quality=baixa&post=1")).toEqual({ enabled: true, quality: "baixa" });
		expect(readPostSettings("?quality=ultra")).toEqual({ enabled: true, quality: "ultra" });
		expect(readPostSettings("?quality=toString")).toEqual({ enabled: true, quality: null });
	});
});
