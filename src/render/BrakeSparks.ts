import * as THREE from "three";
import { SurfaceSample } from "../world/SurfaceProbe";
import { NO_DEPTH } from "./imageTexture";
import { shiftPoints } from "./shiftPoints";

const MAX_SPARKS = 1024;
/** Duração máxima de uma faísca (s) */
const MAX_LIFE = 0.45;
/** Pontas da estrela em que uma parte das faíscas estoura no fim, como o aço ao ser cortado */
const STAR_POINTS = 3;

/**
 * Faíscas de aço incandescente dos freios: riscos em buffer circular, animados inteiramente no vertex shader a partir do nascimento.
 * Cada uma nasce quase branca, cai, quica uma vez no piso e esfria; parte delas estoura em estrela. A CPU só escreve quando uma nasce; sem nenhuma viva, nada é desenhado.
 */
export default class BrakeSparks {
	readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;

	/** Posição inicial (m) e instante do nascimento (s) */
	private readonly origins = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SPARKS * 4), 4);
	/** Velocidade inicial (m/s) e duração (s) */
	private readonly motions = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SPARKS * 4), 4);
	/** Altura do piso sob o nascimento (m) e inclinação dele (m por m, em X e Z) */
	private readonly floors = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SPARKS * 3), 3);
	/** Velocidade do carro (m/s): a câmera o acompanha, então o risco é o movimento em relação a ele */
	private readonly carVelocity = new THREE.Vector3();
	private head = 0;
	private time = 0;
	private lastDeath = 0;

	constructor() {
		const geometry = new THREE.InstancedBufferGeometry();
		// um risco e as pontas da estrela, em z: 0 é o risco
		const corners: number[] = [];
		const index: number[] = [];
		for (let quad = 0; quad <= STAR_POINTS; quad++) {
			corners.push(0, -1, quad, 1, -1, quad, 0, 1, quad, 1, 1, quad);
			index.push(...[0, 1, 2, 2, 1, 3].map((corner) => 4 * quad + corner));
		}
		geometry.setIndex(index);
		geometry.setAttribute("position", new THREE.Float32BufferAttribute(corners, 3));
		for (const attribute of [this.origins, this.motions, this.floors]) attribute.setUsage(THREE.DynamicDrawUsage);
		geometry.setAttribute("origin", this.origins);
		geometry.setAttribute("motion", this.motions);
		geometry.setAttribute("ground", this.floors);
		geometry.instanceCount = 0;

		const material = new THREE.ShaderMaterial({
			name: "BrakeSparks",
			uniforms: {
				time: { value: 0 },
				carVelocity: { value: this.carVelocity },
				depthMap: { value: NO_DEPTH },
			},
			vertexShader: /* glsl */ `
				#define GRAVITY 9.8
				#define DRAG 2.5
				#define BOUNCE 0.35
				#define EXPOSURE 0.013
				#define BURST 0.62
				attribute vec4 origin;
				attribute vec4 motion;
				attribute vec3 ground;
				uniform float time;
				uniform vec3 carVelocity;
				varying vec2 vTrail; // da cabeça (0) à cauda (1), e de lado a lado (−1 a 1)
				varying float vAge;
				varying float vThin;
				varying float vStar;

				float hash(float n) { return fract(sin(n) * 43758.5453); }

				void main() {
					float elapsed = time - origin.w;
					vAge = elapsed / motion.w;
					vTrail = position.xy;
					// só um quarto estoura; as pontas não existem antes disso
					float seed = hash(origin.w * 91.7 + motion.x * 13.1 + motion.z * 7.3);
					vStar = position.z > 0.5 ? 1.0 : 0.0;
					if (vAge < 0.0 || vAge >= 1.0 || (vStar > 0.5 && (vAge < BURST || seed > 0.25))) {
						gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
						return;
					}
					float drag = exp(-DRAG * elapsed);
					vec2 moved = motion.xz * (1.0 - drag) / DRAG;
					// queda livre até o piso e um quique
					float start = origin.y - ground.x;
					float fall = sqrt(motion.y * motion.y + 2.0 * GRAVITY * start);
					float after = elapsed - (motion.y + fall) / GRAVITY;
					float lift = after < 0.0 ? motion.y : BOUNCE * fall;
					float t = after < 0.0 ? elapsed : after;
					float height = max(0.005, (after < 0.0 ? start : 0.0) + lift * t - 0.5 * GRAVITY * t * t);
					vec3 center = vec3(origin.x + moved.x, ground.x + dot(ground.yz, moved) + height, origin.z + moved.y);
					vec3 velocity = vec3(motion.x * drag, lift - GRAVITY * t, motion.z * drag) - carVelocity;

					vec3 headView = (viewMatrix * vec4(center, 1.0)).xyz;
					vec3 trail = mat3(viewMatrix) * velocity * -min(EXPOSURE, elapsed);
					if (vStar > 0.5) {
						float turn = 6.2832 * hash(seed * 57.0 + position.z);
						float reach = 0.02 + 0.07 * (vAge - BURST) / (1.0 - BURST);
						trail = vec3(cos(turn), sin(turn), 0.0) * reach * (0.6 + 0.8 * hash(turn));
					}
					vec3 side = normalize(cross(trail, headView) + vec3(0.0, 1e-5, 0.0));
					// longe, o risco não fica mais fino que a tela mostra: perde brilho no lugar
					float width = max(0.0035, -headView.z * 0.0013) * (1.0 - 0.4 * vStar);
					vThin = min(1.0, 0.0035 / width);
					gl_Position = projectionMatrix * vec4(headView + trail * position.x + side * position.y * width, 1.0);
				}
			`,
			fragmentShader: /* glsl */ `
				varying vec2 vTrail;
				varying float vAge;
				varying float vThin;
				varying float vStar;
				uniform sampler2D depthMap; // o que já está na imagem, quando ela não traz a profundidade

				void main() {
					if (texelFetch(depthMap, ivec2(gl_FragCoord.xy) % textureSize(depthMap, 0), 0).r < gl_FragCoord.z) discard;
					// aço em brasa: quase branco ao sair do disco, amarelo, laranja e vermelho ao esfriar; a cauda, mais fria
					float cold = clamp(vAge + 0.35 * vTrail.x, 0.0, 1.0);
					vec3 color = mix(vec3(46.0, 27.0, 11.0), vec3(26.0, 9.0, 1.2), smoothstep(0.0, 0.35, cold));
					color = mix(color, vec3(9.0, 1.5, 0.08), smoothstep(0.35, 1.0, cold));
					// ao estourar, o carbono do aço queima de novo
					color = mix(color, vec3(34.0, 17.0, 4.0), vStar);
					// na borda, o antisserrilhado amostra fora do risco: sem o limite, a luz ficaria negativa
					vec2 fade = clamp(vec2(1.0 - vTrail.x, 1.0 - vTrail.y * vTrail.y), 0.0, 1.0);
					float strength = fade.x * fade.y * (1.0 - vAge * vAge * vAge);
					gl_FragColor = vec4(color, strength * mix(0.3, 1.0, vThin));
					#include <tonemapping_fragment>
					#include <colorspace_fragment>
				}
			`,
			transparent: true,
			depthWrite: false,
			side: THREE.DoubleSide,
			// soma luz sem tocar no alfa, que o bloom lê como halo
			blending: THREE.CustomBlending,
			blendSrc: THREE.SrcAlphaFactor,
			blendDst: THREE.OneFactor,
			blendSrcAlpha: THREE.ZeroFactor,
			blendDstAlpha: THREE.OneFactor,
		});
		this.mesh = new THREE.Mesh(geometry, material);
		this.mesh.name = "brake_sparks";
		this.mesh.frustumCulled = false;
		this.mesh.visible = false;
		this.mesh.renderOrder = 9;
	}

	/**
	 * Solta uma faísca.
	 * @param ground piso sob ela (m)
	 * @param vx velocidade inicial (m/s)
	 * @param reach até onde ela vai em relação ao carro antes de apagar (m)
	 */
	emit(
		x: number,
		y: number,
		z: number,
		ground: Readonly<SurfaceSample>,
		vx: number,
		vy: number,
		vz: number,
		reach: number,
	): void {
		const slot = this.head++ % MAX_SPARKS;
		const { carVelocity } = this;
		const speed = Math.hypot(vx - carVelocity.x, vy - carVelocity.y, vz - carVelocity.z);
		const life = Math.min(MAX_LIFE, reach / Math.max(speed, 0.1));
		this.origins.setXYZW(slot, x, Math.max(y, ground.height), z, this.time);
		this.motions.setXYZW(slot, vx, vy, vz, life);
		const { normal } = ground;
		this.floors.setXYZ(slot, ground.height, -normal.x / normal.y, -normal.z / normal.y);
		this.origins.needsUpdate = this.motions.needsUpdate = this.floors.needsUpdate = true;
		this.mesh.geometry.instanceCount = Math.min(this.head, MAX_SPARKS);
		this.lastDeath = Math.max(this.lastDeath, this.time + life);
	}

	/** @param carVelocity velocidade do carro no mundo (m/s) */
	update(carVelocity: Readonly<THREE.Vector3>, deltaTime: number): void {
		this.time += deltaTime;
		this.mesh.material.uniforms.time.value = this.time;
		this.carVelocity.copy(carVelocity);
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
	}
}
