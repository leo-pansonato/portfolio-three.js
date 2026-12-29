import { readFileSync, statSync } from "node:fs";
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { VEHICLE_DEFINITIONS } from "../../src/data/vehicles";
import ModelLoader from "../../src/loaders/ModelLoader";
import VehicleManager from "../../src/managers/VehicleManager";

interface GltfJson {
	nodes: { name?: string }[];
	materials: { name: string; normalTexture?: object; extensions?: Record<string, unknown> }[];
	meshes: { primitives: { material: number; attributes: Record<string, number> }[] }[];
}

/** Cabeçalho JSON de um `.glb` compilado por tools/assets */
function readGlb(path: string): GltfJson {
	const file = readFileSync(`public/${path}`);
	return JSON.parse(file.toString("utf8", 20, 20 + file.readUInt32LE(12)));
}

function mesh(name: string, transparent = false): THREE.Mesh {
	return new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ name, transparent }));
}

async function shadowsOf(...meshes: THREE.Mesh[]) {
	const loader = { setMeshoptDecoder: vi.fn(), load: vi.fn() };
	loader.load.mockImplementation((_path: string, onLoad: (gltf: { scene: THREE.Group }) => void) =>
		onLoad({ scene: new THREE.Group().add(...meshes.map((m) => m.clone())) }),
	);
	const manager = new VehicleManager(new ModelLoader(loader as never));
	const { body } = await manager.loadVehicle(Object.values(VEHICLE_DEFINITIONS)[0]);
	return body.children.map((child) => [
		((child as THREE.Mesh).material as THREE.Material).name,
		child.castShadow,
		child.receiveShadow,
	]);
}

describe("modelos compilados", () => {
	for (const definition of Object.values(VEHICLE_DEFINITIONS)) {
		it(`${definition.body.modelPath} tem silhueta, partes móveis, lanternas e oclusão, em poucas primitivas`, () => {
			const { modelPath } = definition.body;
			const gltf = readGlb(modelPath);
			const nodes = gltf.nodes.map((node) => node.name);
			const materials = gltf.materials.map((material) => material.name);

			expect(nodes).toEqual(
				expect.arrayContaining(["shadow_proxy", "part_steering", "part_needle_speedo", "part_needle_tacho"]),
			);
			expect(materials).toEqual(expect.arrayContaining(["shadow_proxy", "paint", "brake_light"]));
			const primitives = gltf.meshes.flatMap((m) => m.primitives);
			expect(primitives.length).toBeLessThan(110);
			expect(primitives.filter((primitive) => !("_AO" in primitive.attributes))).toHaveLength(1);
			expect(statSync(`public/${modelPath}`).size).toBeLessThan(8e6);
		});
	}

	it("o pneu mantém o relevo da banda e do flanco", () => {
		const gltf = readGlb("assets/models/wheel.glb");
		const tire = gltf.materials.findIndex((material) => material.name === "tire");
		const primitives = gltf.meshes.flatMap((m) => m.primitives).filter(({ material }) => material === tire);

		expect(gltf.materials[tire].normalTexture).toBeDefined();
		expect(primitives.length).toBeGreaterThan(0);
		for (const { attributes } of primitives) expect(attributes).toHaveProperty("TEXCOORD_0");
	});
});

describe("sombras dos modelos", () => {
	it("com silhueta, só ela projeta sombra e as outras malhas recebem", async () => {
		expect(await shadowsOf(mesh("paint"), mesh("glass", true), mesh("shadow_proxy"))).toEqual([
			["paint", false, true],
			["glass", false, true],
			["shadow_proxy", true, false],
		]);
	});

	it("sem silhueta, projetam as malhas opacas", async () => {
		expect(await shadowsOf(mesh("paint"), mesh("glass", true))).toEqual([
			["paint", true, true],
			["glass", false, true],
		]);
	});
});
