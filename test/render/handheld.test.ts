import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import LightingManager from "../../src/managers/LightingManager";
import { HANDHELD_REACH, scaleTrafficFade, TRAFFIC_FADE } from "../../src/render/trafficMaterial";

afterEach(() => {
	vi.unstubAllGlobals();
	vi.resetModules();
});

describe("imagem no celular", () => {
	it("a Média deixa o desfoque e a alta densidade desligados, e o menu a reconhece", async () => {
		vi.stubGlobal("matchMedia", () => ({ matches: true }));
		vi.resetModules();
		const { GRAPHICS_PRESETS, presetOf } = await import("../../src/render/graphicsOptions");
		expect(GRAPHICS_PRESETS.media).toMatchObject({ motionBlur: "off", highDensity: false });
		expect(presetOf({ ...GRAPHICS_PRESETS.media })).toBe("media");
		expect(GRAPHICS_PRESETS.ultra.motionBlur).toBe("alta");
	});

	it("no trânsito, cada nível continua começando onde o anterior acaba, e o fim da vista não muda", () => {
		const fade = scaleTrafficFade(HANDHELD_REACH);
		expect(fade.far.slice(0, 2)).toEqual(fade.near.slice(2));
		expect(fade.mini.slice(0, 2)).toEqual(fade.far.slice(2));
		expect(fade.mini[3]).toBe(TRAFFIC_FADE.mini[3]);
		expect(fade.near[0]).toBeLessThan(0);
	});

	it("as sombras usam três cascatas e três leituras, e a distância só mexe nas de longe", () => {
		const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
		const sun = { color: new THREE.Color(), intensity: 5, direction: new THREE.Vector3(0, 1, 0) };
		const lighting = new LightingManager(new THREE.Scene(), new THREE.PerspectiveCamera(), sun, true);
		lighting.setShadowDistance(100);
		const { lights, splits } = lighting.sunShadows!;
		expect(lights).toHaveLength(3);
		expect(splits).toEqual([14, 45, 100]);
		expect(THREE.ShaderChunk.shadowmap_pars_fragment.match(/vogelDiskSample\( \d, 3, phi \)/g)).toHaveLength(3);
		lighting.dispose();
		THREE.ShaderChunk.shadowmap_pars_fragment = chunk;
	});
});
