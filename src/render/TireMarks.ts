import * as THREE from "three";
import { SurfaceSample } from "../world/SurfaceProbe";
import { shiftPoints } from "./shiftPoints";

/** Trechos guardados; os mais antigos somem aos poucos */
const MAX_SEGMENTS = 1536;
/** Comprimento de cada trecho no asfalto e em piso solto, onde o rastro é contínuo (m) */
const SEGMENT_LENGTH = [0.3, 0.6];
/** Pegada do pneu (m): largura da banda e comprimento do contato */
const TREAD_WIDTH = 0.25;
const PATCH_LENGTH = 0.16;
/** Altura sobre o piso, contra z-fighting (m) */
const HEIGHT = 0.006;
/** Salto maior que isto num quadro é reposicionamento, não rastro (m) */
const MAX_STEP = 6;

/** Fim do rastro de uma roda: ponto no piso, metade da largura e o que ela deixa */
interface MarkPoint {
	x: number;
	y: number;
	z: number;
	edgeX: number;
	edgeY: number;
	edgeZ: number;
	strength: number;
	looseness: number;
}

interface Trail {
	active: boolean;
	segment: number;
	/** Onde o trecho atual começa e onde a roda está */
	readonly start: MarkPoint;
	readonly end: MarkPoint;
}

function createMarkPoint(): MarkPoint {
	return { x: 0, y: 0, z: 0, edgeX: 0, edgeY: 0, edgeZ: 0, strength: 0, looseness: 0 };
}

/**
 * Marcas dos pneus, coladas ao relevo: borracha no asfalto e sulco em piso solto. Uma fita de quads por roda num único
 * buffer circular.
 * O material multiplica a cor do piso já iluminado, então sombra, brilho e névoa dele continuam valendo.
 */
export default class TireMarks {
	readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;

	private readonly positions = new THREE.BufferAttribute(new Float32Array(MAX_SEGMENTS * 4 * 3), 3);
	/** x: posição na largura (−1 a 1), y: intensidade (0–1), z: piso solto (0–1) */
	private readonly marks = new THREE.BufferAttribute(new Float32Array(MAX_SEGMENTS * 4 * 3), 3);
	private readonly order = new THREE.BufferAttribute(new Float32Array(MAX_SEGMENTS * 4), 1);
	private readonly trails: Trail[];
	private head = 0;

	constructor(wheelCount: number) {
		this.trails = Array.from({ length: wheelCount }, () => ({
			active: false,
			segment: 0,
			start: createMarkPoint(),
			// sem posição conhecida até a primeira atualização
			end: { ...createMarkPoint(), x: NaN },
		}));

		const index = new Uint16Array(MAX_SEGMENTS * 6);
		for (let i = 0; i < MAX_SEGMENTS; i++)
			index.set(
				[0, 1, 2, 2, 1, 3].map((corner) => i * 4 + corner),
				i * 6,
			);
		const geometry = new THREE.BufferGeometry();
		geometry.setIndex(new THREE.BufferAttribute(index, 1));
		for (const attribute of [this.positions, this.marks, this.order]) attribute.setUsage(THREE.DynamicDrawUsage);
		geometry.setAttribute("position", this.positions);
		geometry.setAttribute("mark", this.marks);
		geometry.setAttribute("order", this.order);
		geometry.setDrawRange(0, 0);

		const material = new THREE.ShaderMaterial({
			name: "TireMarks",
			uniforms: { head: { value: 0 } },
			vertexShader: /* glsl */ `
				attribute vec3 mark;
				attribute float order;
				uniform float head;
				varying vec3 vMark;
				void main() {
					vMark = mark;
					vMark.y *= 1.0 - smoothstep(${(MAX_SEGMENTS * 0.75).toFixed(1)}, ${MAX_SEGMENTS.toFixed(1)}, head - order);
					gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
				}
			`,
			fragmentShader: /* glsl */ `
				varying vec3 vMark;
				void main() {
					// ombros do pneu marcam mais que o centro; três sulcos longitudinais
					float across = abs(vMark.x);
					float pixel = fwidth(vMark.x);
					float body = 1.0 - smoothstep(0.86, 1.0 + pixel, across);
					float shoulder = mix(0.72, 1.0, smoothstep(0.35, 0.85, across));
					float groove = abs(fract(vMark.x * 2.0 + 0.5) - 0.5);
					groove = mix(1.0, smoothstep(0.05, 0.12, groove), 0.45 * (1.0 - smoothstep(0.1, 0.4, pixel)));
					float rubber = vMark.y * body * shoulder * groove;
					// o sulco escurece pouco: é o mesmo piso, revolvido e na sombra das bordas
					vec3 tint = mix(vec3(0.3, 0.29, 0.29), vec3(0.66, 0.62, 0.58), vMark.z);
					gl_FragColor = vec4(mix(vec3(1.0), tint, rubber), 1.0);
				}
			`,
			blending: THREE.CustomBlending,
			blendSrc: THREE.ZeroFactor,
			blendDst: THREE.SrcColorFactor,
			transparent: true,
			depthWrite: false,
			// o desenho do relevo fica a milímetros do piso consultado
			polygonOffset: true,
			polygonOffsetFactor: -2,
			polygonOffsetUnits: -4,
			toneMapped: false,
		});
		this.mesh = new THREE.Mesh(geometry, material);
		this.mesh.name = "tire_marks";
		this.mesh.frustumCulled = false;
		// antes dos vidros
		this.mesh.renderOrder = -1;
	}

	/**
	 * Continua (ou interrompe, com intensidade 0) o rastro de uma roda até o ponto de contato (x, z).
	 * @param ground piso nesse ponto
	 * @param forwardX direção da roda no piso, unitária
	 * @param strength borracha ou sulco deixado (0–1)
	 */
	update(
		wheel: number,
		x: number,
		z: number,
		ground: Readonly<SurfaceSample>,
		forwardX: number,
		forwardZ: number,
		strength: number,
	): void {
		const trail = this.trails[wheel];
		const { start, end } = trail;
		const dx = x - end.x;
		const dz = z - end.z;
		const step = Math.hypot(dx, dz);
		if (strength <= 0 || !(step <= MAX_STEP)) {
			trail.active = false;
			end.x = x;
			end.y = ground.height;
			end.z = z;
			return;
		}
		if (step < 0.01) return;

		// borda perpendicular ao movimento, com a largura da pegada vista nessa direção e deitada no piso
		const dirX = dx / step;
		const dirZ = dz / step;
		const along = Math.abs(dirX * forwardX + dirZ * forwardZ);
		const across = Math.abs(dirX * forwardZ - dirZ * forwardX);
		const half = 0.5 * (TREAD_WIDTH * along + PATCH_LENGTH * across);
		end.edgeX = -dirZ * half;
		end.edgeZ = dirX * half;
		end.edgeY = -(ground.normal.x * end.edgeX + ground.normal.z * end.edgeZ) / ground.normal.y;
		end.looseness = ground.looseness;
		if (!trail.active) {
			trail.active = true;
			end.strength = 0;
			this.beginSegment(trail);
		}
		end.x = x;
		end.y = ground.height;
		end.z = z;
		end.strength = strength;
		this.writeSegment(trail);
		const length = SEGMENT_LENGTH[ground.looseness > 0.5 ? 1 : 0];
		if (Math.hypot(x - start.x, z - start.z) >= length) this.beginSegment(trail);
	}

	/** O zero do mundo andou (m): os rastros ficam onde estão */
	shiftOrigin(x: number, z: number): void {
		shiftPoints(this.positions, x, z);
		for (const { start, end } of this.trails) {
			for (const point of [start, end]) {
				point.x -= x;
				point.z -= z;
			}
		}
	}

	/** Apaga todos os rastros */
	clear(): void {
		this.head = 0;
		this.mesh.geometry.setDrawRange(0, 0);
		for (const trail of this.trails) {
			trail.active = false;
			trail.end.x = NaN;
		}
	}

	/** Começa um trecho onde a roda está */
	private beginSegment(trail: Trail): void {
		trail.segment = this.head++;
		Object.assign(trail.start, trail.end);
		this.writeSegment(trail);
		this.mesh.material.uniforms.head.value = this.head;
		this.mesh.geometry.setDrawRange(0, Math.min(this.head, MAX_SEGMENTS) * 6);
	}

	private writeSegment({ segment, start, end }: Trail): void {
		const vertex = (segment % MAX_SEGMENTS) * 4;
		this.writeEdge(vertex, start);
		this.writeEdge(vertex + 2, end);
		for (let i = 0; i < 4; i++) this.order.setX(vertex + i, segment);

		this.positions.addUpdateRange(vertex * 3, 12);
		this.marks.addUpdateRange(vertex * 3, 12);
		this.order.addUpdateRange(vertex, 4);
		this.positions.needsUpdate = this.marks.needsUpdate = this.order.needsUpdate = true;
	}

	/** As duas bordas do rastro num ponto */
	private writeEdge(vertex: number, { x, y, z, edgeX, edgeY, edgeZ, strength, looseness }: MarkPoint): void {
		this.positions.setXYZ(vertex, x - edgeX, y - edgeY + HEIGHT, z - edgeZ);
		this.positions.setXYZ(vertex + 1, x + edgeX, y + edgeY + HEIGHT, z + edgeZ);
		this.marks.setXYZ(vertex, -1, strength, looseness);
		this.marks.setXYZ(vertex + 1, 1, strength, looseness);
	}

	dispose(): void {
		this.mesh.removeFromParent();
		this.mesh.geometry.dispose();
		this.mesh.material.dispose();
	}
}
