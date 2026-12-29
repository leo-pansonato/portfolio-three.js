import * as THREE from "three";
import { VehicleTelemetry } from "../vehicle/VehicleTelemetry";
import { applyVertexOcclusion } from "./vertexOcclusion";

/** Nome que tools/assets dá ao material do disco de freio */
const DISC = "brake_disc";
/**
 * Energia de frenagem que leva um disco frio ao brilho pleno (J) e constante de tempo do resfriamento (s).
 * Artístico: um disco real precisa de várias frenagens fortes para ficar incandescente.
 */
const FULL_HEAT = 260e3;
const COOLING_TIME = 5;
/** Radiância do disco no brilho pleno */
const GLOW = 1.1;

/**
 * Aço escurecido com perfil radial: cubo frio, faixa de atrito mais quente para fora e riscos concêntricos.
 * O raio sai da posição na malha, plana e centrada no eixo.
 */
export function createDiscMaterial(
	source: THREE.MeshStandardMaterial,
	geometry: THREE.BufferGeometry,
): THREE.MeshStandardMaterial {
	const disc = source.clone();
	disc.color.setScalar(0.1);
	disc.metalness = 0.85;
	disc.roughness = 0.38;
	disc.emissive.setRGB(1, 0.09, 0.004);
	disc.emissiveIntensity = 0;
	geometry.computeBoundingSphere();
	const { center, radius } = geometry.boundingSphere!;
	disc.onBeforeCompile = (shader, renderer) => {
		applyVertexOcclusion(shader, renderer);
		shader.uniforms.discCenter = { value: center.clone() };
		shader.uniforms.discRadius = { value: radius };
		shader.vertexShader = shader.vertexShader
			.replace(
				"#include <common>",
				"#include <common>\nuniform vec3 discCenter;\nuniform float discRadius;\nvarying float vDisc;",
			)
			.replace(
				"#include <begin_vertex>",
				"#include <begin_vertex>\nvDisc = length(position - discCenter) / discRadius;",
			);
		shader.fragmentShader = shader.fragmentShader
			.replace("#include <common>", "#include <common>\nvarying float vDisc;")
			.replace(
				"#include <emissivemap_fragment>",
				/* glsl */ `
				float discFace = smoothstep(0.44, 0.5, vDisc);
				float discGroove = 0.5 + 0.5 * sin(vDisc * 260.0);
				diffuseColor.rgb *= mix(0.35, 0.8 + 0.4 * discGroove, discFace);
				totalEmissiveRadiance *= mix(0.03, mix(0.45, 1.0, smoothstep(0.5, 0.8, vDisc)), discFace)
					* (1.0 - 0.45 * smoothstep(0.9, 1.0, vDisc)) * (0.8 + 0.2 * discGroove);
				`,
			);
	};
	disc.customProgramCacheKey = () => "brake_disc";
	return disc;
}

/** Discos de freio que ficam incandescentes com a energia dissipada em cada roda */
export default class BrakeGlow {
	/** Calor de cada disco (0 = frio, 1 = brilho pleno) */
	readonly heat: number[];
	private readonly discs: (THREE.MeshStandardMaterial | null)[];

	/** Troca o material dos discos por cópias próprias, liberadas junto com as rodas */
	constructor(wheels: readonly THREE.Object3D[]) {
		this.heat = wheels.map(() => 0);
		this.discs = wheels.map((wheel) => {
			let disc: THREE.MeshStandardMaterial | null = null;
			wheel.traverse((object) => {
				if (!(object instanceof THREE.Mesh) || object.material.name !== DISC) return;
				disc ??= createDiscMaterial(object.material as THREE.MeshStandardMaterial, object.geometry);
				object.material = disc;
			});
			return disc;
		});
	}

	/** Leva todos os discos pelo menos a este calor (0–1) */
	warmTo(heat: number): void {
		for (let i = 0; i < this.heat.length; i++) this.heat[i] = Math.max(this.heat[i], heat);
	}

	update(telemetry: Readonly<VehicleTelemetry>, wheelRadius: number, deltaTime: number): void {
		const cooling = Math.exp(-deltaTime / COOLING_TIME);
		for (let i = 0; i < this.heat.length; i++) {
			const { longitudinalForce, angularVelocity } = telemetry.wheels[i];
			// só a força contrária ao giro esquenta o freio
			const power = telemetry.brake > 0 ? Math.max(0, -longitudinalForce * angularVelocity * wheelRadius) : 0;
			this.heat[i] = Math.min(1, this.heat[i] * cooling + (power * deltaTime) / FULL_HEAT);
			const disc = this.discs[i];
			if (disc) disc.emissiveIntensity = GLOW * this.heat[i] ** 2;
		}
	}
}
