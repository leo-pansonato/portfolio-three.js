import { describe, expect, it } from "vitest";
import { GRAPHICS_PRESET_IDS, GRAPHICS_PRESETS, presetOf } from "../../src/render/graphicsOptions";
import { DEFAULT_SETTINGS, parseSettings } from "../../src/settings/settings";

describe("opções gráficas", () => {
	it("cada nível pronto é reconhecido pelos itens, e mudar um item vira personalizada", () => {
		for (const id of GRAPHICS_PRESET_IDS) expect(presetOf({ ...GRAPHICS_PRESETS[id] })).toBe(id);
		expect(presetOf({ ...GRAPHICS_PRESETS.media, bloom: false })).toBe("personalizada");
	});

	it("o que estava guardado antes dos itens separados continua valendo", () => {
		const { graphics } = parseSettings({ graphics: { quality: "alta", adaptiveResolution: false } });
		expect(graphics).toEqual({
			...DEFAULT_SETTINGS.graphics,
			quality: "alta",
			detail: GRAPHICS_PRESETS.alta,
			adaptiveResolution: false,
		});
	});

	it("um nível pronto ignora itens guardados, que podem ser de uma definição antiga dele", () => {
		const { detail } = parseSettings({ graphics: { quality: "baixa", detail: { bloom: true } } }).graphics;
		expect(detail).toBe(GRAPHICS_PRESETS.baixa);
	});

	it("na personalizada, guarda os itens válidos e troca os estranhos pelos padrões", () => {
		const { graphics } = parseSettings({
			graphics: {
				quality: "personalizada",
				detail: { textures: "baixa", shadows: "toString", bloom: false },
				resolutionScale: 9,
				frameLimit: 45,
				brightness: 0.8,
			},
		});
		expect(graphics.detail).toEqual({ ...GRAPHICS_PRESETS.media, textures: "baixa", bloom: false });
		expect(graphics).toMatchObject({ resolutionScale: 1, frameLimit: 0, brightness: 0.8 });
	});
});
