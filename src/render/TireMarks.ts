import * as THREE from "three";

/** Trechos guardados; os mais antigos somem aos poucos */
const MAX_SEGMENTS = 1536;
/** Comprimento de cada trecho (m) */
const SEGMENT_LENGTH = 0.3;
/** Pegada do pneu (m): largura da banda e comprimento do contato */
const TREAD_WIDTH = 0.25;
const PATCH_LENGTH = 0.16;
/** Altura sobre o piso, contra z-fighting (m) */
const HEIGHT = 0.006;
/** Salto maior que isto num quadro é reposicionamento, não rastro (m) */
const MAX_STEP = 6;

interface Trail {
	active: boolean;
	segment: number;
	x: number;
	z: number;
	/** Início do trecho atual: ponto, bordas e intensidade */
	startX: number;
	startZ: number;
	edgeX: number;
	edgeZ: number;
	strength: number;
}

/**
 * Marcas de borracha no piso plano (y = 0): uma fita de quads por roda num único buffer circular.
 * O material multiplica a cor do piso já iluminado, então sombra, brilho e névoa dele continuam valendo.
 */
export default class TireMarks {
	readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;

	private readonly positions = new THREE.BufferAttribute(new Float32Array(MAX_SEGMENTS * 4 * 3), 3);
	/** x: posição na largura (−1 a 1), y: intensidade (0–1) */
	private readonly marks = new THREE.BufferAttribute(new Float32Array(MAX_SEGMENTS * 4 * 2), 2);
	private readonly order = new THREE.BufferAttribute(new Float32Array(MAX_SEGMENTS * 4), 1);
	private readonly trails: Trail[];
	private head = 0;

	constructor(wheelCount: number) {
		this.trails = Array.from({ length: wheelCount }, () => ({
			active: false,
			segment: 0,
			x: 0,
			z: 0,
			startX: 0,
			startZ: 0,
			edgeX: 0,
			edgeZ: 0,
			strength: 0,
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
				attribute vec2 mark;
				attribute float order;
				uniform float head;
				varying vec2 vMark;
				void main() {
					vMark = mark;
					vMark.y *= 1.0 - smoothstep(${(MAX_SEGMENTS * 0.75).toFixed(1)}, ${MAX_SEGMENTS.toFixed(1)}, head - order);
					gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
				}
			`,
			fragmentShader: /* glsl */ `
				varying vec2 vMark;
				void main() {
					// ombros do pneu marcam mais que o centro; três sulcos longitudinais
					float across = abs(vMark.x);
					float pixel = fwidth(vMark.x);
					float body = 1.0 - smoothstep(0.86, 1.0 + pixel, across);
					float shoulder = mix(0.72, 1.0, smoothstep(0.35, 0.85, across));
					float groove = abs(fract(vMark.x * 2.0 + 0.5) - 0.5);
					groove = mix(1.0, smoothstep(0.05, 0.12, groove), 0.45 * (1.0 - smoothstep(0.1, 0.4, pixel)));
					float rubber = vMark.y * body * shoulder * groove;
					gl_FragColor = vec4(mix(vec3(1.0), vec3(0.3, 0.29, 0.29), rubber), 1.0);
				}
			`,
			blending: THREE.CustomBlending,
			blendSrc: THREE.ZeroFactor,
			blendDst: THREE.SrcColorFactor,
			transparent: true,
			depthWrite: false,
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
	 * @param forwardX direção da roda no piso, unitária
	 * @param strength borracha depositada (0–1)
	 */
	update(wheel: number, x: number, z: number, forwardX: number, forwardZ: number, strength: number): void {
		const trail = this.trails[wheel];
		const dx = x - trail.x;
		const dz = z - trail.z;
		const step = Math.hypot(dx, dz);
		const wasActive = trail.active;
		if (strength <= 0 || step > MAX_STEP) {
			trail.active = false;
			trail.x = x;
			trail.z = z;
			return;
		}
		if (step < 0.01) return;

		// borda perpendicular ao movimento, com a largura da pegada vista nessa direção
		const dirX = dx / step;
		const dirZ = dz / step;
		const along = Math.abs(dirX * forwardX + dirZ * forwardZ);
		const across = Math.abs(dirX * forwardZ - dirZ * forwardX);
		const half = 0.5 * (TREAD_WIDTH * along + PATCH_LENGTH * across);
		const edgeX = -dirZ * half;
		const edgeZ = dirX * half;

		if (!wasActive) {
			trail.active = true;
			this.beginSegment(trail, trail.x, trail.z, edgeX, edgeZ, 0);
		}
		this.writeSegment(trail, x, z, edgeX, edgeZ, strength);
		trail.x = x;
		trail.z = z;
		if (Math.hypot(x - trail.startX, z - trail.startZ) >= SEGMENT_LENGTH) {
			this.beginSegment(trail, x, z, edgeX, edgeZ, strength);
		}
	}

	private beginSegment(trail: Trail, x: number, z: number, edgeX: number, edgeZ: number, strength: number): void {
		trail.segment = this.head++;
		trail.startX = x;
		trail.startZ = z;
		trail.edgeX = edgeX;
		trail.edgeZ = edgeZ;
		trail.strength = strength;
		this.writeSegment(trail, x, z, edgeX, edgeZ, strength);
		this.mesh.material.uniforms.head.value = this.head;
		this.mesh.geometry.setDrawRange(0, Math.min(this.head, MAX_SEGMENTS) * 6);
	}

	private writeSegment(trail: Trail, x: number, z: number, edgeX: number, edgeZ: number, strength: number): void {
		const vertex = (trail.segment % MAX_SEGMENTS) * 4;
		this.positions.setXYZ(vertex, trail.startX - trail.edgeX, HEIGHT, trail.startZ - trail.edgeZ);
		this.positions.setXYZ(vertex + 1, trail.startX + trail.edgeX, HEIGHT, trail.startZ + trail.edgeZ);
		this.positions.setXYZ(vertex + 2, x - edgeX, HEIGHT, z - edgeZ);
		this.positions.setXYZ(vertex + 3, x + edgeX, HEIGHT, z + edgeZ);
		this.marks.setXY(vertex, -1, trail.strength);
		this.marks.setXY(vertex + 1, 1, trail.strength);
		this.marks.setXY(vertex + 2, -1, strength);
		this.marks.setXY(vertex + 3, 1, strength);
		for (let i = 0; i < 4; i++) this.order.setX(vertex + i, trail.segment);

		this.positions.addUpdateRange(vertex * 3, 12);
		this.marks.addUpdateRange(vertex * 2, 8);
		this.order.addUpdateRange(vertex, 4);
		this.positions.needsUpdate = this.marks.needsUpdate = this.order.needsUpdate = true;
	}

	dispose(): void {
		this.mesh.removeFromParent();
		this.mesh.geometry.dispose();
		this.mesh.material.dispose();
	}
}
