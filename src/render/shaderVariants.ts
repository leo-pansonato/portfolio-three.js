import * as THREE from "three";
import { applyLightHalo, LightHalo } from "./lightHalo";
import { applyMetallicPaint } from "./metallicPaint";
import { applyTunnelLight, WORLD_POSITION } from "./tunnelLight";
import { applyVertexOcclusion } from "./vertexOcclusion";

/** Textura de 1×1 que não altera nada; compartilhada por todos os materiais e nunca liberada */
function neutralTexture(r: number, g: number, b: number): THREE.DataTexture {
	const texture = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1);
	texture.needsUpdate = true;
	return texture;
}

const WHITE = neutralTexture(255, 255, 255);
const FLAT_NORMAL = neutralTexture(128, 128, 255);

/** Textura neutra daqui: não pertence a quem usa o material e não deve ser liberada */
export function isNeutralTexture(resource: unknown): boolean {
	return resource === WHITE || resource === FLAT_NORMAL;
}

/** O mesmo código para todo material opaco de veículo; o halo é um valor de cada um */
function vehicleShader(halo?: LightHalo): THREE.Material["onBeforeCompile"] {
	return (shader, renderer) => {
		applyVertexOcclusion(shader, renderer);
		applyLightHalo(shader, halo);
		applyMetallicPaint(shader);
		applyTunnelLight(shader, WORLD_POSITION);
	};
}

/**
 * Cópia de um material de veículo: `clone` não leva o gancho do shader.
 * @param halo brilho que o bloom espalha em volta do material, se for uma luz (mesmo shader; muda só o valor)
 */
export function cloneVehicleMaterial<T extends THREE.MeshStandardMaterial>(source: T, halo?: LightHalo): T {
	const copy = source.clone();
	unifyShaderVariant(copy);
	if (halo && !copy.transparent) copy.onBeforeCompile = vehicleShader(halo);
	return copy;
}

/**
 * Faz um material de veículo cair em uma das poucas variantes de shader comuns a todos os carros. Cada combinação de
 * "tem textura", "tem relevo" e "dupla face" é um programa de ~350 ms; aqui todo material tem as duas texturas
 * (neutras quando faltam) e os opacos são dupla face. Sobram opaco, pintura (verniz), vidro e película, mais os das rodas.
 */
export function unifyShaderVariant(material: THREE.Material): void {
	if (!(material instanceof THREE.MeshStandardMaterial)) return;
	material.map ??= WHITE;
	if (!material.normalMap) {
		material.normalMap = FLAT_NORMAL;
		material.normalScale.set(0, 0);
	}
	// película de vidro de face única: visível só por fora, tem de continuar assim
	if (!material.transparent) material.side = THREE.DoubleSide;
	// em duas passadas, o three alterna entre dois programas a cada quadro
	material.forceSinglePass = true;
	// vidro fica de fora: a oclusão apagaria o reflexo dele
	if (!material.transparent) {
		material.onBeforeCompile = vehicleShader();
		material.customProgramCacheKey = () => "vehicle";
	} else {
		material.onBeforeCompile = (shader) => applyTunnelLight(shader, WORLD_POSITION);
		material.customProgramCacheKey = () => "vehicle-glass";
	}
	material.needsUpdate = true;
}

/** Um material de cada variante que os veículos usam: compilá-los adianta os shaders antes de os modelos chegarem */
export function createVehicleShaderSamples(): THREE.MeshStandardMaterial[] {
	const samples = [
		new THREE.MeshPhysicalMaterial({ name: "amostra_opaco" }),
		new THREE.MeshPhysicalMaterial({ name: "amostra_pintura", clearcoat: 1 }),
		new THREE.MeshPhysicalMaterial({ name: "amostra_vidro", transparent: true, side: THREE.DoubleSide }),
		new THREE.MeshPhysicalMaterial({ name: "amostra_pelicula", transparent: true, side: THREE.FrontSide }),
		new THREE.MeshStandardMaterial({ name: "amostra_roda" }),
	];
	samples.forEach(unifyShaderVariant);
	return samples;
}
