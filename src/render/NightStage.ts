import * as THREE from "three";
import { GROUND, PAINT_BAND } from "./Ground";
import { NIGHT_LAYER } from "./layers";
import { Pose } from "./VehicleView";

/** Altura e meia-distância entre os faróis (m) */
const LAMP = { height: 0.65, halfSpacing: 0.68 };

const float = (value: number) => value.toFixed(4);

/** Claridade do céu antes do sol na direção `dir`, com `dawn` de 0 (noite) a 1 (quase dia) */
const NIGHT_SKY = /* glsl */ `
	uniform float dawn;

	vec3 nightSky(vec3 dir) {
		float up = max(dir.y, 0.0);
		// o sol do dawn_4k nasce a 45° entre +X e +Z
		float toSun = max(dot(normalize(vec3(dir.x, 0.0, dir.z) + 1e-5), vec3(0.7071, 0.0, 0.7071)), 0.0);
		vec3 zenith = mix(vec3(0.0016, 0.0022, 0.005), vec3(0.05, 0.075, 0.16), dawn);
		vec3 low = mix(vec3(0.004, 0.006, 0.013), vec3(0.26, 0.19, 0.24), dawn);
		vec3 sky = mix(low, zenith, 1.0 - exp(-5.0 * up));
		vec3 glow = vec3(1.0, 0.42, 0.16) * exp(-14.0 * up) * pow(toSun, 3.0);
		return sky + glow * (0.02 + 1.3 * dawn * dawn);
	}
`;

/**
 * Madrugada: o que se vê e se dirige enquanto o cenário carrega. Céu que clareia com o progresso, pista escura
 * iluminada pelos faróis e contorno das caixas, numa camada própria e com poucos shaders curtos.
 */
export default class NightStage {
	private readonly dawn = { value: 0 };
	private readonly car = {
		position: { value: new THREE.Vector3() },
		/** Frente do carro no piso (x, z) */
		heading: { value: new THREE.Vector2(1, 0) },
		/** Do centro aos faróis e às lanternas (m) */
		reach: { value: 2.2 },
	};
	private readonly group = new THREE.Group();
	private readonly outlines: THREE.LineSegments[] = [];
	private readonly forward = new THREE.Vector3();

	constructor(
		scene: THREE.Scene,
		private readonly outlineMaterial: THREE.Material,
	) {
		this.group.name = "madrugada";
		this.group.add(this.createSky(), this.createRoad());
		this.group.traverse((object) => object.layers.set(NIGHT_LAYER));
		scene.add(this.group);
	}

	get materials(): THREE.Material[] {
		return this.group.children.map((child) => (child as THREE.Mesh).material as THREE.Material);
	}

	/** Desenha as arestas de `mesh` na madrugada; o contorno acompanha a mesh */
	outline(mesh: THREE.Mesh): void {
		const lines = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry), this.outlineMaterial);
		lines.layers.set(NIGHT_LAYER);
		mesh.add(lines);
		this.outlines.push(lines);
	}

	/**
	 * @param progress carregamento já suavizado (0–1)
	 * @param halfLength metade do comprimento do veículo (m)
	 */
	update(progress: number, vehicle: Pose, halfLength: number): void {
		this.dawn.value = progress;
		this.car.reach.value = halfLength;
		this.car.position.value.copy(vehicle.position);
		this.forward.set(1, 0, 0).applyQuaternion(vehicle.quaternion);
		this.car.heading.value.set(this.forward.x, this.forward.z).normalize();
	}

	private createSky(): THREE.Mesh {
		const material = new THREE.ShaderMaterial({
			name: "night_sky",
			uniforms: { dawn: this.dawn },
			vertexShader: /* glsl */ `
				varying vec3 vDirection;
				void main() {
					vec4 view = inverse(projectionMatrix) * vec4(position.xy, 1.0, 1.0);
					vDirection = transpose(mat3(viewMatrix)) * (view.xyz / view.w);
					gl_Position = vec4(position.xy, 1.0, 1.0);
				}
			`,
			fragmentShader: /* glsl */ `
				#include <common>
				#include <dithering_pars_fragment>
				${NIGHT_SKY}
				varying vec3 vDirection;
				void main() {
					gl_FragColor = vec4(nightSky(normalize(vDirection)), 1.0);
					#include <tonemapping_fragment>
					#include <colorspace_fragment>
				}
			`,
			depthWrite: false,
		});
		const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
		mesh.frustumCulled = false;
		mesh.renderOrder = 1000;
		return mesh;
	}

	private createRoad(): THREE.Mesh {
		const material = new THREE.ShaderMaterial({
			name: "night_road",
			uniforms: {
				dawn: this.dawn,
				carPosition: this.car.position,
				carHeading: this.car.heading,
				carReach: this.car.reach,
			},
			vertexShader: /* glsl */ `
				varying vec3 vWorld;
				void main() {
					vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
					gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
				}
			`,
			fragmentShader: /* glsl */ `
				${NIGHT_SKY}
				uniform vec3 carPosition;
				uniform vec2 carHeading;
				uniform float carReach;
				varying vec3 vWorld;

				${PAINT_BAND}

				float hash(vec2 p) {
					vec3 q = fract(p.xyx * 0.1031);
					q += dot(q, q.yzx + 33.33);
					return fract((q.x + q.y) * q.z);
				}

				float grain(vec2 p) {
					vec2 i = floor(p);
					vec2 f = fract(p);
					f = f * f * (3.0 - 2.0 * f);
					return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y);
				}

				/** Farol baixo em coordenadas do carro (x à frente, y à direita): facho largo, com corte acima do horizonte */
				float lamp(vec2 local, float side) {
					vec3 v = vec3(local.x - carReach, local.y - side * ${float(LAMP.halfSpacing)}, -${float(LAMP.height)});
					float d = length(v);
					vec3 dir = v / d;
					float across = atan(dir.y, max(dir.x, 1e-3));
					float beam = exp(-9.0 * across * across) * smoothstep(0.0, 0.25, dir.x);
					float down = smoothstep(-0.62, -0.1, dir.z) * smoothstep(0.0, -0.022, dir.z);
					return beam * down * (${float(LAMP.height)} / d) / (d * d) * d * 9.0;
				}

				void main() {
					vec2 p = vWorld.xz;
					vec2 pixel = fwidth(p);
					float laneOffset = p.y / ${float(GROUND.laneWidth)} + ${float(GROUND.lanes / 2)};
					float line = abs(fract(laneOffset + 0.5) - 0.5) * ${float(GROUND.laneWidth)};
					float index = floor(laneOffset + 0.5);
					float inside = step(-0.5, index) * step(index, ${float(GROUND.lanes)} + 0.5);
					float border = step(index, 0.5) + step(${float(GROUND.lanes)} - 0.5, index);
					float dash = band(mod(p.x, 12.0) - 6.0, 2.0, pixel.x);
					float paint = inside * band(line, 0.065, pixel.y) * max(min(border, 1.0), dash);

					float detail = 1.0 - smoothstep(0.004, 0.03, max(pixel.x, pixel.y));
					float albedo = 0.05 * mix(0.8, 0.45 + 0.7 * grain(p * 90.0), detail) * (0.8 + 0.4 * grain(p * 0.7));
					vec3 surface = mix(vec3(albedo), vec3(0.6), paint);

					vec2 toPoint = p - carPosition.xz;
					vec2 local = vec2(dot(toPoint, carHeading), dot(toPoint, vec2(-carHeading.y, carHeading.x)));
					vec3 light = vec3(1.0, 0.86, 0.68) * 14.0 * (lamp(local, 1.0) + lamp(local, -1.0));
					// lanternas traseiras
					vec2 tail = vec2(min(local.x + carReach, 0.0), max(abs(local.y) - 0.7, 0.0));
					light += vec3(1.0, 0.05, 0.03) * 0.9 * smoothstep(0.35, 0.0, local.x + carReach) / (0.6 + 6.0 * dot(tail, tail));

					vec3 toGround = vWorld - cameraPosition;
					vec3 dir = normalize(toGround);
					vec3 horizon = nightSky(vec3(dir.x, 0.0, dir.z));
					vec3 color = surface * (light + 2.5 * nightSky(vec3(0.0, 0.3, 0.0)));
					// rasante, o asfalto reflete o céu
					color += 0.35 * pow(1.0 + dir.y, 6.0) * nightSky(vec3(dir.x, 0.05 - dir.y, dir.z));
					float haze = smoothstep(${float(Math.log(12))}, ${float(Math.log(260))}, log(length(toGround)));
					gl_FragColor = vec4(mix(color, horizon, haze), 1.0);
					#include <tonemapping_fragment>
					#include <colorspace_fragment>
				}
			`,
		});
		const mesh = new THREE.Mesh(new THREE.PlaneGeometry(GROUND.size, GROUND.size).rotateX(-Math.PI / 2), material);
		mesh.frustumCulled = false;
		return mesh;
	}

	/** Remove a madrugada da cena e libera o que é dela (o material dos contornos não é) */
	dispose(): void {
		this.group.removeFromParent();
		for (const mesh of this.group.children as THREE.Mesh[]) {
			mesh.geometry.dispose();
			(mesh.material as THREE.Material).dispose();
		}
		for (const lines of this.outlines) {
			lines.removeFromParent();
			lines.geometry.dispose();
		}
		this.outlines.length = 0;
	}
}
