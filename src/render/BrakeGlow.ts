import * as THREE from "three";
import { WheelTelemetry } from "../vehicle/VehicleTelemetry";
import { applyTunnelLight, WORLD_POSITION } from "./tunnelLight";
import { applyVertexOcclusion } from "./vertexOcclusion";

/** Nome que tools/assets dá ao material do disco de freio */
const DISC = "brake_disc";
/** Constante de tempo com que o calor só visual (`warmTo`) some (s) */
const COOLING_TIME = 5;

/**
 * Luz do ferro por temperatura (°C): radiância linear em vermelho, verde e azul. O ferro real começa a brilhar a ~525 °C,
 * é vermelho escuro a ~700, cereja a ~850 e laranja perto de 1000; aqui cada cor chega um pouco antes, para se ver de dia.
 */
const GLOW: readonly (readonly [number, number, number, number])[] = [
	[490, 0, 0, 0],
	[580, 0.09, 0.001, 0],
	[680, 0.34, 0.007, 0],
	[780, 0.72, 0.035, 0],
	[880, 1, 0.09, 0.003],
	[980, 0.95, 0.14, 0.008],
];

/** Luz do disco nesta temperatura (°C); fora da tabela, a da ponta mais próxima */
export function discGlow(temperature: number, out: THREE.Color): THREE.Color {
	let next = 0;
	while (next < GLOW.length - 1 && temperature > GLOW[next][0]) next++;
	const to = GLOW[next];
	const from = GLOW[Math.max(0, next - 1)];
	const t = to[0] > from[0] ? Math.min(1, (temperature - from[0]) / (to[0] - from[0])) : 0;
	const { lerp } = THREE.MathUtils;
	return out.setRGB(lerp(from[1], to[1], t), lerp(from[2], to[2], t), lerp(from[3], to[3], t));
}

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
	disc.emissive.setRGB(0, 0, 0);
	disc.emissiveIntensity = 1;
	geometry.computeBoundingSphere();
	const { center, radius } = geometry.boundingSphere!;
	disc.onBeforeCompile = (shader, renderer) => {
		applyVertexOcclusion(shader, renderer);
		applyTunnelLight(shader, WORLD_POSITION);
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

/** Discos de freio que ficam incandescentes pela temperatura de cada um na física */
export default class BrakeGlow {
	/** Temperatura mostrada além da física, na abertura (°C) */
	private shown = 0;
	private readonly discs: (THREE.MeshStandardMaterial | null)[];

	/** Troca o material dos discos por cópias próprias, liberadas junto com as rodas */
	constructor(wheels: readonly THREE.Object3D[]) {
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

	/** Mostra todos os discos pelo menos a esta temperatura (°C), sem mudar a física; depois eles esfriam */
	warmTo(temperature: number): void {
		this.shown = Math.max(this.shown, temperature);
	}

	update(wheels: readonly Readonly<WheelTelemetry>[], deltaTime: number): void {
		this.shown *= Math.exp(-deltaTime / COOLING_TIME);
		for (let i = 0; i < this.discs.length; i++) {
			const disc = this.discs[i];
			if (disc) discGlow(Math.max(this.shown, wheels[i].brakeTemperature), disc.emissive);
		}
	}
}
