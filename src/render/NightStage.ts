import * as THREE from "three";
import { GROUND, PAINT_BAND } from "./Ground";
import { NIGHT_LAYER } from "./layers";
import { plantUniforms } from "./plantMaterial";
import { Pose } from "./VehicleView";

/** Altura e meia-distância entre os faróis (m) */
const LAMP = { height: 0.65, halfSpacing: 0.68 };

const float = (value: number) => value.toFixed(4);

/** Claridade do céu antes do sol na direção `dir`, com `dawn` de 0 (noite) a 1 (quase dia) */
const NIGHT_SKY = /* glsl */ `
	uniform float dawn;

	vec3 nightSky(vec3 dir) {
		float up = max(dir.y, 0.0);
		// o sol da madrugada nasce a 45° entre +X e +Z
		float toSun = max(dot(normalize(vec3(dir.x, 0.0, dir.z) + 1e-5), vec3(0.7071, 0.0, 0.7071)), 0.0);
		vec3 zenith = mix(vec3(0.0016, 0.0022, 0.005), vec3(0.05, 0.075, 0.16), dawn);
		vec3 low = mix(vec3(0.004, 0.006, 0.013), vec3(0.26, 0.19, 0.24), dawn);
		vec3 sky = mix(low, zenith, 1.0 - exp(-5.0 * up));
		vec3 glow = vec3(1.0, 0.42, 0.16) * exp(-14.0 * up) * pow(toSun, 3.0);
		return sky + glow * (0.02 + 1.3 * dawn * dawn);
	}
`;

/** Raio da onda (m) `time` s depois do início: exponencial, para avançar na tela em ritmo constante até o horizonte */
export function waveRadius(time: number): number {
	return time <= 0 ? 0 : 2 * (Math.exp(4.4 * time) - 1);
}

const WAVE_DURATION = 1.5;
/** Momento da onda (s) em que ela já passou do carro e a varredura dele pode começar */
const WAVE_PAST_CAR = 0.55;
/** Espera (s) antes da onda: os primeiros quadros do cenário, que enviam geometrias e sombras, ficam cobertos */
const WAVE_DELAY = 0.2;

/** Onda do amanhecer: dentro dela a madrugada é recortada e o cenário, desenhado por baixo, aparece */
const WAVE = /* glsl */ `
	uniform vec3 waveOrigin;
	uniform float waveRadius;

	vec3 waveGlow(vec3 world) {
		vec3 d = world - waveOrigin;
		float bearing = atan(d.z, d.x);
		float ripple = 0.02 * sin(9.0 * bearing) + 0.012 * sin(23.0 * bearing + 2.0);
		float beyond = length(d) - waveRadius * (1.0 + ripple);
		if (beyond < 0.0) discard;
		float width = 0.12 + 0.035 * waveRadius;
		return waveRadius > 0.0 ? vec3(1.0, 0.5, 0.2) * (5.0 * exp(-beyond / width) + 0.5 * exp(-beyond / (6.0 * width))) : vec3(0.0);
	}
`;

/** À frente da superfície real, que está no mesmo lugar */
const IN_FRONT = "gl_Position.z -= 0.0001 * gl_Position.w;";

/**
 * Madrugada: céu antes do sol, pista escura iluminada pelos faróis e contorno das caixas, numa camada própria e com
 * poucos shaders curtos, mais a onda que a recorta. Só o visual; quem decide quando ela aparece é o DawnTransition.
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
	private readonly boxes: THREE.Mesh[] = [];
	private readonly road: THREE.Mesh;
	/** O mesmo shader do plano, com as faixas de uma via ou sem pintura */
	private readonly roadMaterials: Readonly<Record<"road" | "terrain", THREE.ShaderMaterial>>;
	/** Vias com relevo, cobertas pela mesma pista escura; a geometria é de quem as criou */
	private readonly roadCovers: THREE.Mesh[] = [];
	private readonly wave = {
		waveOrigin: { value: new THREE.Vector3() },
		waveRadius: { value: 0 },
	};
	private readonly skyOpacity = { value: 1 };
	/** Tempo da onda (s); null antes de `startWave` */
	private waveTime: number | null = null;
	private readonly boxMaterial = this.createSolidMaterial("night_box", false);
	private readonly edgeMaterial = this.createSolidMaterial("night_edges", true);
	private readonly forward = new THREE.Vector3();

	constructor(scene: THREE.Scene) {
		this.group.name = "madrugada";
		this.road = this.createPlane();
		this.roadMaterials = {
			road: this.createRoadMaterial(2),
			terrain: this.createRoadMaterial(0),
		};
		this.group.add(this.createSky(), this.road);
		this.group.traverse((object) => object.layers.set(NIGHT_LAYER));
		scene.add(this.group);
	}

	get materials(): THREE.Material[] {
		const own = this.group.children.map((child) => (child as THREE.Mesh).material as THREE.Material);
		return [...own, ...Object.values(this.roadMaterials), this.boxMaterial, this.edgeMaterial];
	}

	/** Cobre `mesh` com um volume escuro de arestas acesas, que acompanha a mesh */
	cover(mesh: THREE.Mesh): void {
		const box = new THREE.Mesh(mesh.geometry, this.boxMaterial);
		box.visible = this.group.visible;
		box.add(new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry), this.edgeMaterial));
		box.traverse((object) => object.layers.set(NIGHT_LAYER));
		mesh.add(box);
		this.boxes.push(box);
	}

	/** Cobre uma via com relevo, ou o terreno em volta, com o piso escuro iluminado pelos faróis */
	coverRoad(mesh: THREE.Mesh, kind: "road" | "terrain" = "road"): void {
		const cover = new THREE.Mesh(mesh.geometry, this.roadMaterials[kind]);
		cover.matrixAutoUpdate = false;
		cover.layers.set(NIGHT_LAYER);
		cover.visible = this.group.visible;
		mesh.add(cover);
		this.roadCovers.push(cover);
	}

	/** Desfaz `cover` ou `coverRoad`; chamar antes de liberar a mesh */
	uncover(mesh: THREE.Mesh): void {
		for (const covers of [this.boxes, this.roadCovers]) {
			const index = covers.findIndex((cover) => cover.parent === mesh);
			if (index < 0) continue;
			const [cover] = covers.splice(index, 1);
			cover.removeFromParent();
			(cover.children[0] as THREE.LineSegments | undefined)?.geometry.dispose();
		}
	}

	/** Mostra ou esconde a planície; sem ela, o chão é só o que foi coberto */
	showPlane(visible: boolean): void {
		this.road.visible = visible;
	}

	/** O zero do mundo andou (m) */
	shiftOrigin(x: number, z: number): void {
		this.wave.waveOrigin.value.x -= x;
		this.wave.waveOrigin.value.z -= z;
	}

	set visible(visible: boolean) {
		this.group.visible = visible;
		for (const cover of this.roadCovers) cover.visible = visible;
		for (const box of this.boxes) box.visible = visible;
		if (!visible) plantUniforms.plantReveal.value.z = 1e6;
	}

	/** Volta ao começo, sem onda */
	reset(): void {
		this.waveTime = null;
		this.wave.waveRadius.value = 0;
		plantUniforms.plantReveal.value.z = 0;
		this.skyOpacity.value = 1;
	}

	/** Abre a onda a partir do veículo */
	startWave(): void {
		this.waveTime = -WAVE_DELAY;
		this.wave.waveOrigin.value.copy(this.car.position.value);
	}

	/** A onda já se afastou do veículo */
	get isWavePastCar(): boolean {
		return this.waveTime !== null && this.waveTime >= WAVE_PAST_CAR;
	}

	/** A onda chegou ao horizonte */
	get finished(): boolean {
		return this.waveTime !== null && this.waveTime >= WAVE_DURATION;
	}

	/**
	 * @param clarity claridade do céu (0 = noite, 1 = quase dia)
	 * @param halfLength metade do comprimento do veículo (m)
	 */
	update(deltaTime: number, clarity: number, vehicle: Pose, halfLength: number): void {
		this.dawn.value = clarity;
		this.car.reach.value = halfLength;
		this.car.position.value.copy(vehicle.position);
		this.forward.set(1, 0, 0).applyQuaternion(vehicle.quaternion);
		this.car.heading.value.set(this.forward.x, this.forward.z).normalize();
		if (this.waveTime === null) return;
		this.waveTime += deltaTime;
		this.wave.waveRadius.value = waveRadius(this.waveTime);
		// as plantas passariam por cima da cobertura: só crescem onde ela já foi recortada
		const { x, z } = this.wave.waveOrigin.value;
		plantUniforms.plantReveal.value.set(x, z, this.wave.waveRadius.value);
		this.skyOpacity.value = 1 - THREE.MathUtils.smoothstep(this.waveTime, 0.35 * WAVE_DURATION, WAVE_DURATION);
	}

	private createSolidMaterial(name: string, edges: boolean): THREE.ShaderMaterial {
		return new THREE.ShaderMaterial({
			name,
			uniforms: this.wave,
			vertexShader: /* glsl */ `
				varying vec3 vWorld;
				void main() {
					vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
					gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
					${IN_FRONT}
					${edges ? IN_FRONT : ""}
				}
			`,
			fragmentShader: /* glsl */ `
				${WAVE}
				varying vec3 vWorld;
				void main() {
					gl_FragColor = vec4(${edges ? "vec3(0.5, 0.4, 0.29)" : "vec3(0.006, 0.008, 0.012)"} + waveGlow(vWorld), 1.0);
					#include <tonemapping_fragment>
					#include <colorspace_fragment>
				}
			`,
		});
	}

	private createSky(): THREE.Mesh {
		const material = new THREE.ShaderMaterial({
			name: "night_sky",
			uniforms: { dawn: this.dawn, skyOpacity: this.skyOpacity },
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
				uniform float skyOpacity;
				varying vec3 vDirection;
				void main() {
					gl_FragColor = vec4(nightSky(normalize(vDirection)), skyOpacity);
					#include <tonemapping_fragment>
					#include <colorspace_fragment>
				}
			`,
			depthWrite: false,
			transparent: true,
		});
		const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
		mesh.frustumCulled = false;
		// primeiro dos transparentes: só cobre o céu, que não escreve profundidade
		mesh.renderOrder = -2;
		return mesh;
	}

	/** Planície, pintada ao longo de X */
	private createPlane(): THREE.Mesh {
		const cells = GROUND.size / GROUND.cell;
		const geometry = new THREE.PlaneGeometry(GROUND.size, GROUND.size, cells, cells).rotateX(-Math.PI / 2);
		const { array, count } = geometry.getAttribute("position");
		const coords = new Float32Array(2 * count);
		for (let i = 0; i < count; i++) coords.set([array[3 * i], array[3 * i + 2]], 2 * i);
		geometry.setAttribute("roadCoord", new THREE.BufferAttribute(coords, 2));
		const mesh = new THREE.Mesh(geometry, this.createRoadMaterial(GROUND.lanes));
		mesh.frustumCulled = false;
		return mesh;
	}

	/** Faixas pintadas nas vias em linhas de luz */
	setRoadLanes(lanes: number): void {
		this.roadMaterials.road.uniforms.lanes.value = lanes;
	}

	/** @param lanes faixas pintadas em volta do eixo; 0 = sem pintura */
	private createRoadMaterial(lanes: number): THREE.ShaderMaterial {
		return new THREE.ShaderMaterial({
			name: "night_road",
			uniforms: {
				lanes: { value: lanes },
				dawn: this.dawn,
				carPosition: this.car.position,
				carHeading: this.car.heading,
				carReach: this.car.reach,
				...this.wave,
			},
			vertexShader: /* glsl */ `
				attribute vec2 roadCoord;
				varying vec3 vWorld;
				varying vec2 vLane; // ao longo da via e distância ao eixo (m)
				void main() {
					vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
					vLane = roadCoord;
					gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
					${IN_FRONT}
				}
			`,
			fragmentShader: /* glsl */ `
				${NIGHT_SKY}
				${WAVE}
				uniform vec3 carPosition;
				uniform vec2 carHeading;
				uniform float carReach;
				uniform float lanes;
				varying vec3 vWorld;
				varying vec2 vLane;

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
					vec2 lanePixel = fwidth(vLane);
					float laneOffset = vLane.y / ${float(GROUND.laneWidth)} + 0.5 * lanes;
					float line = abs(fract(laneOffset + 0.5) - 0.5) * ${float(GROUND.laneWidth)};
					float index = floor(laneOffset + 0.5);
					float inside = step(-0.5, index) * step(index, lanes + 0.5) * step(0.5, lanes);
					float border = step(index, 0.5) + step(lanes - 0.5, index);
					float dash = band(mod(vLane.x, 12.0) - 6.0, 2.0, lanePixel.x);
					float paint = inside * band(line, 0.065, lanePixel.y) * max(min(border, 1.0), dash);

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
					gl_FragColor = vec4(mix(color, horizon, haze) + waveGlow(vWorld), 1.0);
					#include <tonemapping_fragment>
					#include <colorspace_fragment>
				}
			`,
		});
	}

	/** Remove a madrugada da cena e libera o que é dela */
	dispose(): void {
		this.group.removeFromParent();
		for (const mesh of this.group.children as THREE.Mesh[]) mesh.geometry.dispose();
		for (const cover of [...this.boxes, ...this.roadCovers]) this.uncover(cover.parent as THREE.Mesh);
		for (const material of this.materials) material.dispose();
	}
}
