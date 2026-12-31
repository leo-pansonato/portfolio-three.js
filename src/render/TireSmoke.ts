import * as THREE from "three";
import { SurfaceSample } from "../world/SurfaceProbe";
import { shiftPoints } from "./shiftPoints";

const MAX_PUFFS = 256;
/** Duração de uma baforada (s), entre mínimo e máximo, e a fração dela que a poeira dura */
const LIFE = [3, 5.5];
const DUST_LIFE = 0.55;
/** Altura do piso em que nasce (m) */
const EMIT_HEIGHT = 0.12;
/** Brisa (m/s) */
const WIND = new THREE.Vector3(0.7, 0, 0.45);
const NOISE_SIZE = 256;

/** Direção do sol e luz recebida pela fumaça, coerentes com o LightingManager e o céu do amanhecer */
const SUN_DIRECTION = new THREE.Vector3(1, 1, 1).normalize();
const SUN_LIGHT = new THREE.Color(1.15, 0.76, 0.6);
const SKY_LIGHT = new THREE.Color(0.42, 0.35, 0.47);
/** Cor da poeira sob a mesma luz: a da areia do piso */
const DUST_TINT = new THREE.Color(1, 0.74, 0.62);

/** Ruído suave de várias oitavas que se repete nas bordas (0–255) */
function createNoiseTexture(): THREE.DataTexture {
	const data = new Uint8Array(NOISE_SIZE * NOISE_SIZE);
	const sum = new Float32Array(data.length);
	let amplitude = 0.5;
	for (let cells = 4; cells <= 128; cells *= 2, amplitude *= 0.56) {
		const lattice = Float32Array.from({ length: cells * cells }, () => Math.random());
		const at = (x: number, y: number) => lattice[(y % cells) * cells + (x % cells)];
		for (let i = 0; i < sum.length; i++) {
			const x = ((i % NOISE_SIZE) / NOISE_SIZE) * cells;
			const y = (Math.floor(i / NOISE_SIZE) / NOISE_SIZE) * cells;
			const cx = Math.floor(x);
			const cy = Math.floor(y);
			const u = THREE.MathUtils.smootherstep(x - cx, 0, 1);
			const v = THREE.MathUtils.smootherstep(y - cy, 0, 1);
			const top = THREE.MathUtils.lerp(at(cx, cy), at(cx + 1, cy), u);
			const bottom = THREE.MathUtils.lerp(at(cx, cy + 1), at(cx + 1, cy + 1), u);
			sum[i] += amplitude * THREE.MathUtils.lerp(top, bottom, v);
		}
	}
	for (let i = 0; i < data.length; i++) data[i] = 255 * THREE.MathUtils.clamp((sum[i] - 0.28) / 0.55, 0, 1);
	const texture = new THREE.DataTexture(data, NOISE_SIZE, NOISE_SIZE, THREE.RedFormat);
	texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
	texture.magFilter = THREE.LinearFilter;
	texture.minFilter = THREE.LinearMipmapLinearFilter;
	texture.generateMipmaps = true;
	texture.needsUpdate = true;
	return texture;
}

/**
 * Fumaça e poeira dos pneus: baforadas em buffer circular, animadas inteiramente no vertex shader a partir do nascimento.
 * A CPU só escreve quando uma baforada nasce; sem nenhuma viva, a malha não é desenhada.
 */
export default class TireSmoke {
	readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;

	/** Posição inicial (m) e instante do nascimento (s) */
	private readonly origins = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PUFFS * 4), 4);
	/** Velocidade inicial (m/s) e duração (s) */
	private readonly motions = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PUFFS * 4), 4);
	/** Semente (0–1), calor em vapor (J) e quanto é poeira (0–1) */
	private readonly looks = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PUFFS * 3), 3);
	/** Inclinação do piso onde nasceu (m por m, em X e Z) */
	private readonly slopes = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PUFFS * 2), 2);
	private readonly noise = createNoiseTexture();
	private head = 0;
	private time = 0;
	private lastDeath = 0;

	constructor() {
		const geometry = new THREE.InstancedBufferGeometry();
		geometry.setIndex([0, 1, 2, 2, 1, 3]);
		const corners = new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]);
		geometry.setAttribute("position", new THREE.BufferAttribute(corners, 3));
		for (const attribute of [this.origins, this.motions, this.looks, this.slopes])
			attribute.setUsage(THREE.DynamicDrawUsage);
		geometry.setAttribute("origin", this.origins);
		geometry.setAttribute("motion", this.motions);
		geometry.setAttribute("look", this.looks);
		geometry.setAttribute("slope", this.slopes);
		geometry.instanceCount = 0;

		const material = new THREE.ShaderMaterial({
			name: "TireSmoke",
			uniforms: {
				time: { value: 0 },
				noiseMap: { value: this.noise },
				sunDirection: { value: SUN_DIRECTION },
				wind: { value: WIND },
				sunLight: { value: SUN_LIGHT },
				skyLight: { value: SKY_LIGHT },
				dustTint: { value: DUST_TINT },
			},
			vertexShader: /* glsl */ `
				attribute vec4 origin;
				attribute vec4 motion;
				attribute vec3 look;
				attribute vec2 slope;
				uniform float time;
				uniform vec3 sunDirection;
				uniform vec3 wind;
				varying vec2 vCorner;
				varying vec4 vPuff; // idade (0–1), semente, profundidade óptica, distância à câmera
				varying vec2 vHeight; // altura do fragmento e raio (m)
				varying vec3 vSun; // direção do sol no referencial do quad
				varying float vDust;

				void main() {
					float elapsed = time - origin.w;
					float age = elapsed / motion.w;
					vCorner = position.xy;
					if (age < 0.0 || age >= 1.0) {
						gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
						return;
					}
					// o ar freia a baforada em ~1/3 s; depois ela só sobe devagar
					vec3 center = origin.xyz + motion.xyz * (1.0 - exp(-3.0 * elapsed)) / 3.0;
					center += wind * (elapsed - (1.0 - exp(-elapsed)));
					// quente, a fumaça sobe; a poeira só paira
					center.y += (0.18 * elapsed + 0.05 * elapsed * elapsed) * (1.0 - 0.85 * look.z);
					vDust = look.z;
					// revolve enquanto sobe
					vec2 swirl = vec2(1.9, 2.3) * elapsed + 40.0 * look.x;
					center.xz += 0.16 * elapsed * vec2(sin(swirl.x), cos(swirl.y)) / (1.0 + 0.5 * elapsed);
					// acompanha o relevo
					center.y += dot(slope, center.xz - origin.xz);
					// a poeira já nasce espalhada pela largura do pneu e se funde num rastro
					float radius = 0.24 + 0.3 * look.z + (1.7 + 0.9 * look.x) * (1.0 - exp(-0.62 * elapsed));
					// o mesmo vapor num volume maior deixa passar mais luz
					vPuff = vec4(age, look.x, 0.00026 * look.y * pow(radius + 0.35, -1.3) * smoothstep(-0.05, 0.35, elapsed), 0.0);

					float angle = 6.2832 * look.x + (look.x - 0.5) * elapsed;
					mat2 turn = mat2(cos(angle), sin(angle), -sin(angle), cos(angle));
					vec4 view = viewMatrix * vec4(center, 1.0);
					view.xy += turn * position.xy * radius;
					vPuff.w = -view.z;
					vec3 world = (inverse(viewMatrix) * view).xyz;
					float ground = origin.y - ${EMIT_HEIGHT} + dot(slope, world.xz - origin.xz);
					vHeight = vec2(world.y - ground, radius);
					vec3 sun = mat3(viewMatrix) * sunDirection;
					vSun = vec3(sun.xy * turn, sun.z);
					gl_Position = projectionMatrix * view;
				}
			`,
			fragmentShader: /* glsl */ `
				uniform sampler2D noiseMap;
				uniform vec3 sunLight;
				uniform vec3 skyLight;
				uniform vec3 dustTint;
				varying float vDust;
				varying vec2 vCorner;
				varying vec4 vPuff;
				varying vec2 vHeight;
				varying vec3 vSun;

				void main() {
					float r2 = dot(vCorner, vCorner);
					if (r2 > 1.0) discard;
					float age = vPuff.x;
					// o detalhe cresce menos que a baforada
					vec2 uv = vCorner * (0.15 + 0.1 * vHeight.y) + vPuff.y * vec2(7.3, 3.1);
					// domínio torcido: fiapos em vez de manchas redondas
					vec2 warp = vec2(
						texture2D(noiseMap, uv * 0.5 + age * 0.04).r,
						texture2D(noiseMap, uv * 0.5 + 0.47 - age * 0.05).r
					) - 0.5;
					float billow = texture2D(noiseMap, uv + 0.22 * warp).r;
					float wisp = texture2D(noiseMap, uv * 2.3 - 0.3 * warp + vPuff.y).r;
					float shape = 0.65 * billow + 0.35 * wisp;
					// a borda se desfaz pelo ruído, cada vez mais com a idade
					float body = (1.0 - r2) * (1.0 - r2);
					float density = smoothstep(0.12, 0.95, body * 1.25 + (shape - 0.55) * (0.7 + 1.2 * age) - 0.12 * age);
					density *= smoothstep(1.0, 0.72, r2);
					float fade = smoothstep(0.0, 0.02, age) * smoothstep(1.0, 0.35, age);
					float alpha = 1.0 - exp(-2.2 * density * vPuff.z * fade);
					// some ao encostar no piso e na câmera
					alpha *= smoothstep(0.0, 0.35 * vHeight.y, vHeight.x) * smoothstep(0.4, 1.8, vPuff.w);
					if (alpha < 0.003) discard;

					vec3 normal = normalize(vec3(vCorner + 1.6 * warp + 0.8 * (wisp - 0.5), sqrt(1.0 - r2) + 0.25));
					float lit = 0.5 + 0.5 * dot(normal, vSun);
					// contra o sol a fumaça fina acende
					float through = pow(max(0.0, -vSun.z), 4.0) * (1.0 - 0.7 * density);
					vec3 color = skyLight * mix(0.7, 1.1, shape) + sunLight * (lit * lit * 0.8 + 1.3 * through);
					color *= mix(vec3(1.0), dustTint, vDust);
					gl_FragColor = vec4(color, alpha);
					#include <tonemapping_fragment>
					#include <colorspace_fragment>
				}
			`,
			transparent: true,
			depthWrite: false,
		});
		this.mesh = new THREE.Mesh(geometry, material);
		this.mesh.name = "tire_smoke";
		this.mesh.frustumCulled = false;
		this.mesh.visible = false;
		// depois dos vidros
		this.mesh.renderOrder = 10;
	}

	/**
	 * Solta uma baforada rente ao piso.
	 * @param ground piso em (x, z) (m)
	 * @param vx velocidade inicial (m/s)
	 * @param energy calor que ela leva em vapor (J), ou o equivalente em poeira
	 * @param dust quanto dela é poeira (0–1)
	 */
	emit(
		x: number,
		z: number,
		ground: Readonly<SurfaceSample>,
		vx: number,
		vy: number,
		vz: number,
		energy: number,
		dust: number,
	): void {
		const slot = this.head++ % MAX_PUFFS;
		const life = (LIFE[0] + Math.random() * (LIFE[1] - LIFE[0])) * (1 + (DUST_LIFE - 1) * dust);
		this.origins.setXYZW(slot, x, ground.height + EMIT_HEIGHT, z, this.time);
		this.motions.setXYZW(slot, vx, vy, vz, life);
		this.looks.setXYZ(slot, Math.random(), energy, dust);
		this.slopes.setXY(slot, -ground.normal.x / ground.normal.y, -ground.normal.z / ground.normal.y);
		this.origins.needsUpdate = this.motions.needsUpdate = true;
		this.looks.needsUpdate = this.slopes.needsUpdate = true;
		this.mesh.geometry.instanceCount = Math.min(this.head, MAX_PUFFS);
		this.lastDeath = Math.max(this.lastDeath, this.time + life);
	}

	update(deltaTime: number): void {
		this.time += deltaTime;
		this.mesh.material.uniforms.time.value = this.time;
		this.mesh.visible = this.time < this.lastDeath;
	}

	/** O zero do mundo andou (m): o que está no ar fica onde está */
	shiftOrigin(x: number, z: number): void {
		shiftPoints(this.origins, x, z);
	}

	/** Apaga tudo o que está no ar */
	clear(): void {
		this.head = 0;
		this.lastDeath = 0;
		this.mesh.geometry.instanceCount = 0;
		this.mesh.visible = false;
	}

	dispose(): void {
		this.mesh.removeFromParent();
		this.mesh.geometry.dispose();
		this.mesh.material.dispose();
		this.noise.dispose();
	}
}
