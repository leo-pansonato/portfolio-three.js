import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createVehicleShaderSamples, isNeutralTexture, unifyShaderVariant } from "../../src/render/shaderVariants";

/** O que, nestes materiais, muda o programa compilado */
function variant(material: THREE.MeshStandardMaterial): string {
	const { type, map, normalMap, side, transparent, forceSinglePass } = material;
	const clearcoat = (material as THREE.MeshPhysicalMaterial).clearcoat > 0;
	return JSON.stringify([type, !!map, !!normalMap, side, transparent, forceSinglePass, clearcoat]);
}

describe("shaderVariants", () => {
	it("materiais opacos com e sem texturas caem na mesma variante, a da amostra", () => {
		const materials = [
			new THREE.MeshPhysicalMaterial(),
			new THREE.MeshPhysicalMaterial({ map: new THREE.Texture(), side: THREE.DoubleSide }),
			new THREE.MeshPhysicalMaterial({ normalMap: new THREE.Texture() }),
		];
		materials.forEach(unifyShaderVariant);
		const [opaque] = createVehicleShaderSamples();
		expect(new Set(materials.map(variant))).toEqual(new Set([variant(opaque)]));
	});

	it("preserva texturas e relevo próprios; sem relevo, o neutro não inclina a normal", () => {
		const map = new THREE.Texture();
		const normalMap = new THREE.Texture();
		const own = new THREE.MeshPhysicalMaterial({ map, normalMap, normalScale: new THREE.Vector2(1, -1) });
		unifyShaderVariant(own);
		expect([own.map, own.normalMap, own.normalScale.toArray()]).toEqual([map, normalMap, [1, -1]]);

		const plain = new THREE.MeshPhysicalMaterial();
		unifyShaderVariant(plain);
		expect(isNeutralTexture(plain.map) && isNeutralTexture(plain.normalMap)).toBe(true);
		expect(plain.normalScale.toArray()).toEqual([0, 0]);
	});

	it("vidro de face única continua invisível por dentro", () => {
		const film = new THREE.MeshPhysicalMaterial({ transparent: true, side: THREE.FrontSide });
		unifyShaderVariant(film);
		expect(film.side).toBe(THREE.FrontSide);
	});

	it("há uma amostra por variante, sem repetição, e outros tipos de material ficam como estão", () => {
		const samples = createVehicleShaderSamples();
		expect(new Set(samples.map(variant)).size).toBe(samples.length);
		const basic = new THREE.MeshBasicMaterial();
		unifyShaderVariant(basic);
		expect(basic.map).toBeNull();
	});
});
