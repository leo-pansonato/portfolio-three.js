import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { devMode } from "../../src/managers/DevModeManager";
import LightingManager from "../../src/managers/LightingManager";

function createLighting() {
	const scene = new THREE.Scene();
	const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 1000);
	const sun = { color: new THREE.Color(), intensity: 5, direction: new THREE.Vector3(0, 1, 0) };
	return { scene, camera, sun, lighting: new LightingManager(scene, camera, sun) };
}

afterEach(() => devMode.setEnabled(false));

describe("LightingManager", () => {
	it("com o sol apagado, o shader não lê nenhum mapa de sombra", () => {
		const { lighting } = createLighting();
		expect(THREE.ShaderChunk.lights_fragment_begin).toContain("directLight.color.r > 0.0 && linearDepth >= csmx");
		lighting.dispose();
	});

	it("alternar o modo dev duas vezes antes do primeiro quadro não lança erro", () => {
		devMode.setEnabled(false);
		const { scene, lighting } = createLighting();

		expect(() => {
			devMode.toggle();
			devMode.toggle();
			devMode.toggle();
		}).not.toThrow();
		expect(scene.children.filter((child) => child.type === "Group")).toHaveLength(1);

		lighting.update(1 / 60);
		devMode.toggle();
		expect(scene.children.filter((child) => child.type === "Group")).toHaveLength(0);
		lighting.dispose();
	});

	it("dispose remove luzes e helper da cena, libera os shadow maps e para de configurar materiais", () => {
		devMode.setEnabled(true);
		const { scene, lighting } = createLighting();
		lighting.update(1 / 60);
		const lights = scene.children.filter(
			(child): child is THREE.DirectionalLight => child instanceof THREE.DirectionalLight,
		);
		const shadowMap = new THREE.WebGLRenderTarget(1, 1);
		let shadowMapsDisposed = 0;
		shadowMap.addEventListener("dispose", () => shadowMapsDisposed++);
		lights[0].shadow.map = shadowMap;

		lighting.dispose();

		expect(lights).toHaveLength(4);
		expect(scene.children).toHaveLength(0);
		expect(shadowMapsDisposed).toBe(1);

		const material = new THREE.MeshStandardMaterial();
		scene.add(new THREE.Mesh(new THREE.BoxGeometry(), material));
		expect(material.defines?.USE_CSM).toBeUndefined();

		devMode.toggle();
		expect(scene.children).toHaveLength(1);
	});

	it("mantém o onBeforeCompile próprio do material junto com o do CSM e ignora materiais sem luz", () => {
		const { scene, lighting } = createLighting();
		const own = vi.fn();
		const lit = new THREE.MeshStandardMaterial();
		lit.onBeforeCompile = own;
		const unlit = new THREE.MeshBasicMaterial();
		scene.add(new THREE.Mesh(new THREE.BoxGeometry(), [lit, unlit]));

		const shader = { uniforms: {} } as THREE.WebGLProgramParametersWithUniforms;
		lit.onBeforeCompile(shader, {} as THREE.WebGLRenderer);

		expect(own).toHaveBeenCalledOnce();
		expect(shader.uniforms).toHaveProperty("CSM_cascades");
		expect(unlit.defines?.USE_CSM).toBeUndefined();
		lighting.dispose();
	});

	it("material que sai e volta à cena (cache de modelos) não acumula ganchos", () => {
		const { scene, lighting } = createLighting();
		const own = vi.fn();
		const material = new THREE.MeshStandardMaterial();
		material.onBeforeCompile = own;
		const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
		for (let i = 0; i < 3; i++) {
			scene.add(mesh);
			scene.remove(mesh);
		}
		scene.add(mesh);

		const shader = { uniforms: {} } as THREE.WebGLProgramParametersWithUniforms;
		material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
		expect(own).toHaveBeenCalledOnce();
		lighting.dispose();
	});

	it("recalcula as cascatas quando o campo de visão muda", () => {
		const { scene, camera, lighting } = createLighting();
		const light = scene.children.find((child) => child instanceof THREE.DirectionalLight)!;
		const width = () => light.shadow.camera.right - light.shadow.camera.left;
		lighting.update(1 / 60);
		const wide = width();

		camera.fov = 30;
		camera.updateProjectionMatrix();
		lighting.update(1 / 60);
		expect(width()).toBeLessThan(wide);
		lighting.dispose();
	});

	it("sem sol, nenhuma sombra é refeita; quando ele volta, todas são", () => {
		const { scene, sun, lighting } = createLighting();
		const shadows = scene.children
			.filter((child) => child instanceof THREE.DirectionalLight)
			.map(({ shadow }) => Object.assign(shadow, { map: new THREE.WebGLRenderTarget(1, 1), needsUpdate: false }));
		const redrawn = () => shadows.filter((shadow) => shadow.autoUpdate || shadow.needsUpdate).length;
		sun.intensity = 0;
		lighting.update(1 / 60);
		expect(redrawn()).toBe(0);
		sun.intensity = 5;
		lighting.update(1 / 60);
		expect(redrawn()).toBe(4);
		lighting.dispose();
	});

	it("as sombras de longe se revezam, e um salto da câmera refaz todas", () => {
		const { scene, camera, lighting } = createLighting();
		const lights = scene.children.filter((child) => child instanceof THREE.DirectionalLight);
		const redrawn = () => {
			lighting.update(1 / 60);
			const due = lights.map(({ shadow }) => shadow.autoUpdate || shadow.needsUpdate);
			// o que o renderizador faria
			for (const { shadow } of lights) {
				shadow.needsUpdate = false;
				shadow.map ??= {} as THREE.WebGLRenderTarget;
			}
			return due;
		};
		expect(redrawn()).toEqual([true, true, true, true]);
		const turns = [redrawn(), redrawn()];
		for (const turn of turns) expect(turn.filter(Boolean)).toHaveLength(3);
		expect(turns[0]).not.toEqual(turns[1]);
		camera.position.x += 50;
		expect(redrawn()).toEqual([true, true, true, true]);
		for (const { shadow } of lights) shadow.map = null;
		lighting.dispose();
	});
});
