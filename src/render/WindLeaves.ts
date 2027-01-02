import * as THREE from "three";
import { NO_DEPTH } from "./imageTexture";
import { HIDDEN_GLSL, sharpMeshes } from "./motion/sharpMeshes";
import { airLight, sunDirection } from "./sunDirection";

const MAX_LEAVES = 192;
/** Folhas por metro rodado numa paisagem cheia delas, e a velocidade em que o ar do carro começa a levantá-las e as levanta todas (m/s) */
const PER_METER = 1.8;
const SPEED = [7, 22] as const;
/** Duração (s): a menor e quanto o sorteio soma */
const LIFE = [1.5, 1.6] as const;
/** De onde elas saem, a partir do centro do carro: para trás e para os lados (m) */
const BEHIND = 2;
const BESIDE = 1.15;
/** Um quadro em que o carro anda mais que isto é uma mudança de lugar (m) */
const TELEPORT = 6;

/** Altura do piso em (x, z), no mundo (m); null onde folhas não se juntam */
export type LeafFloor = (x: number, z: number) => number | null;

/**
 * Folhas secas que o ar do carro levanta: buffer circular, animado inteiramente no vertex shader a partir do nascimento.
 * A CPU só escreve quando uma nasce; sem nenhuma no ar, nada é desenhado. Posições no mundo.
 */
export default class WindLeaves {
	readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
	/** Posição inicial (m) e instante do nascimento (s) */
	private readonly origins = new THREE.InstancedBufferAttribute(new Float32Array(MAX_LEAVES * 4), 4);
	/** Velocidade inicial (m/s) e duração (s) */
	private readonly motions = new THREE.InstancedBufferAttribute(new Float32Array(MAX_LEAVES * 4), 4);
	private readonly last = { x: NaN, z: NaN };
	private head = 0;
	private time = 0;
	private lastDeath = 0;
	/** Fração da próxima folha já acumulada */
	private owed = 0;

	constructor(private readonly floor: LeafFloor) {
		const geometry = new THREE.InstancedBufferGeometry();
		geometry.setIndex([0, 1, 2, 2, 1, 3]);
		geometry.setAttribute(
			"position",
			new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3),
		);
		for (const attribute of [this.origins, this.motions]) attribute.setUsage(THREE.DynamicDrawUsage);
		geometry.setAttribute("origin", this.origins);
		geometry.setAttribute("motion", this.motions);
		geometry.instanceCount = 0;

		const material = new THREE.ShaderMaterial({
			name: "WindLeaves",
			uniforms: {
				time: { value: 0 },
				sunDirection: { value: sunDirection },
				sunLight: { value: airLight.sun },
				skyLight: { value: airLight.sky },
				depthMap: { value: NO_DEPTH },
			},
			vertexShader: /* glsl */ `
				attribute vec4 origin;
				attribute vec4 motion;
				uniform float time;
				uniform vec3 sunDirection;
				varying vec2 vPlace; // ao longo da folha e de lado a lado (−1 a 1)
				varying float vSeed;
				varying float vSun;

				void main() {
					float elapsed = time - origin.w;
					float age = elapsed / motion.w;
					vPlace = position.xy;
					vSeed = fract(sin(origin.w * 91.7 + motion.x * 13.1 + motion.z * 7.3) * 43758.5453);
					if (age < 0.0 || age >= 1.0) {
						gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
						return;
					}
					// o ar freia a folha em meio segundo; depois ela cai balançando
					float slowed = 0.5 * (1.0 - exp(-2.0 * elapsed));
					vec3 center = origin.xyz + motion.xyz * slowed;
					float sway = 6.2832 * vSeed + (3.0 + 3.0 * vSeed) * elapsed;
					center.xz += 0.16 * min(elapsed, 1.0) * vec2(sin(sway), cos(1.3 * sway));
					float height = center.y - origin.y - 0.75 * elapsed * elapsed / (0.6 + elapsed);
					float landed = smoothstep(0.06, 0.0, height);
					center.y = origin.y + max(0.012, height);

					// gira enquanto voa e deita ao pousar
					float yaw = 6.2832 * vSeed + 4.0 * (vSeed - 0.5) * elapsed;
					float roll = mix((5.0 + 6.0 * vSeed) * elapsed, 0.15, landed);
					vec3 along = vec3(cos(yaw), 0.35 * sin(sway) * (1.0 - landed), sin(yaw));
					vec3 flatSide = vec3(-sin(yaw), 0.0, cos(yaw));
					vec3 side = cos(roll) * flatSide + sin(roll) * vec3(0.0, 1.0, 0.0);
					vSun = abs(dot(normalize(cross(along, side)), sunDirection));
					float size = (0.026 + 0.018 * vSeed) * smoothstep(0.0, 0.05, age) * smoothstep(1.0, 0.9, age);
					vec3 place = center + size * (position.x * along + 0.62 * position.y * side);
					gl_Position = projectionMatrix * modelViewMatrix * vec4(place, 1.0);
				}
			`,
			fragmentShader: /* glsl */ `
				uniform vec3 sunLight;
				uniform vec3 skyLight;
				varying vec2 vPlace;
				varying float vSeed;
				varying float vSun;
				${HIDDEN_GLSL}

				void main() {
					if (hidden()) discard;
					// contorno de folha: larga perto do pé, pontuda na outra ponta
					float t = 0.5 + 0.5 * vPlace.x;
					float width = 1.9 * sqrt(max(t, 0.0)) * (1.0 - t) * 1.35;
					if (abs(vPlace.y) > width) discard;
					vec3 color = mix(vec3(0.2, 0.085, 0.03), vec3(0.42, 0.25, 0.07), fract(vSeed * 7.0));
					color *= 0.75 + 0.35 * fract(vSeed * 31.0);
					color *= mix(1.35, 1.0, smoothstep(0.0, 0.09, abs(vPlace.y)));
					gl_FragColor = vec4(color * (skyLight + 0.6 * sunLight * vSun), 1.0);
					#include <tonemapping_fragment>
					#include <colorspace_fragment>
				}
			`,
			side: THREE.DoubleSide,
			// sem tocar no alfa, que o bloom lê como halo
			blending: THREE.CustomBlending,
			blendSrc: THREE.OneFactor,
			blendDst: THREE.ZeroFactor,
			blendSrcAlpha: THREE.ZeroFactor,
			blendDstAlpha: THREE.OneFactor,
		});
		this.mesh = new THREE.Mesh(geometry, material);
		this.mesh.name = "wind_leaves";
		this.mesh.frustumCulled = false;
		this.mesh.visible = false;
		sharpMeshes.add(this.mesh);
	}

	/**
	 * @param x posição do carro no mundo (m)
	 * @param amount quanto há de folha no chão (0–1)
	 */
	update(x: number, z: number, deltaTime: number, amount: number): void {
		this.time += deltaTime;
		this.mesh.material.uniforms.time.value = this.time;
		this.mesh.visible = this.time < this.lastDeath;
		const { last } = this;
		const dx = x - last.x;
		const dz = z - last.z;
		last.x = x;
		last.z = z;
		const moved = Math.sqrt(dx * dx + dz * dz);
		if (amount === 0 || deltaTime <= 0 || !(moved > 0 && moved < TELEPORT)) return;
		const speed = moved / deltaTime;
		const strength = THREE.MathUtils.smoothstep(speed, ...SPEED);
		this.owed += moved * PER_METER * amount * strength;
		for (; this.owed >= 1; this.owed--) this.emit(x, z, dx / moved, dz / moved, speed);
	}

	/** Solta uma folha atrás do carro, que anda para (forwardX, forwardZ) */
	private emit(x: number, z: number, forwardX: number, forwardZ: number, speed: number): void {
		const side = 2 * Math.random() - 1;
		const beside = BESIDE * side;
		const fromX = x - BEHIND * forwardX - beside * forwardZ;
		const fromZ = z - BEHIND * forwardZ + beside * forwardX;
		const floor = this.floor(fromX, fromZ);
		if (floor === null) return;
		const slot = this.head++ % MAX_LEAVES;
		const life = LIFE[0] + LIFE[1] * Math.random();
		// puxada na direção do carro e jogada para fora
		const drawn = speed * (0.55 + 0.45 * Math.random());
		const out = 2.2 * side + Math.random() - 0.5;
		this.origins.setXYZW(slot, fromX, floor, fromZ, this.time);
		this.motions.setXYZW(
			slot,
			drawn * forwardX - out * forwardZ,
			1.6 + 2.6 * Math.random(),
			drawn * forwardZ + out * forwardX,
			life,
		);
		this.origins.needsUpdate = this.motions.needsUpdate = true;
		this.mesh.geometry.instanceCount = Math.min(this.head, MAX_LEAVES);
		this.lastDeath = Math.max(this.lastDeath, this.time + life);
		this.mesh.visible = true;
	}

	dispose(): void {
		sharpMeshes.delete(this.mesh);
		this.mesh.removeFromParent();
		this.mesh.geometry.dispose();
		this.mesh.material.dispose();
	}
}
