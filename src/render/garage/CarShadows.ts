import * as THREE from "three";
import garage from "../../data/world/garage.json";
import { compileMaterials, withTarget } from "../gpuWarmup";
import type { Pose } from "../VehicleView";

const { lamps, bays, room } = garage;

/** Pontos ao longo de cada lâmpada: cada um projeta a silhueta inteira do carro, e a soma deles é a penumbra */
const LAMP_POINTS = 24;
/** Céu do lado de fora: uma grade de pontos acima da saída (m) */
const SKY = { x: [room.x[1] + 1, room.x[1] + 13], z: [-11, 11], height: 6, rows: 6, columns: 8 } as const;
/** Trecho em que a luz das lâmpadas dá lugar à de fora, em volta dos portões (m) */
const DOORWAY = [room.x[1] - 0.6, room.x[1] + 0.6] as const;
/** Parte da luz que a lâmpada, uma caixa, espalha para os lados; a mesma de `tools/assets/build_garage.mjs` */
const SIDE_GLOW = 0.12;

/** Retângulo do piso que recebe sombra: a sala e a saída (m, em X e Z) */
const SHADOW_AREA = {
	low: [room.x[0], room.z[0]],
	size: [room.x[1] + 12 - room.x[0], room.z[1] - room.z[0]],
} as const;
/** Pontos do mapa por metro */
const DENSITY = 48;
const [WIDTH, HEIGHT] = SHADOW_AREA.size.map((size) => Math.round(size * DENSITY));
/** Em movimento, um de cada tantos pontos de luz; ao parar, todos */
const MOVING_STRIDE = 4;
/** Detalhe da silhueta (m): o erro médio na sombra é de 0,2%, com metade dos triângulos */
const DETAIL = 0.08;
/** Células por eixo na chave de um vértice e vértices na de um triângulo: as duas cabem num número inteiro exato */
const CELLS = 1024;
const MAX_VERTICES = 2 ** 17;
/** Lado, em pontos, da tabela com a luz que chega sem carro nenhum: ela muda devagar */
const LIGHT_GRID = [72, 48] as const;
/** Um carro que andou (m) ou girou (1 − cosseno de meio ângulo) menos que isto não muda a sombra */
const STILL = { distance: 0.0008, turn: 1.5e-7 };

/** Um carro que faz sombra; outra lista de objetos é outro carro */
export interface ShadowCaster {
	readonly objects: readonly THREE.Object3D[];
	readonly pose: Pose;
}

/** De onde vem a luz (m): as lâmpadas e, depois delas, o céu de fora */
function lightPoints(): THREE.Vector3[] {
	const points: THREE.Vector3[] = [];
	const [start, end] = lamps.x;
	for (const bay of bays) {
		for (const aside of [-lamps.aside, lamps.aside]) {
			for (let i = 0; i < LAMP_POINTS; i++) {
				const edge = ((i % 2) - 0.5) * 0.5 * lamps.width;
				points.push(
					new THREE.Vector3(start + ((end - start) * (i + 0.5)) / LAMP_POINTS, lamps.y, bay + aside + edge),
				);
			}
		}
	}
	for (let i = 0; i < SKY.rows; i++) {
		for (let j = 0; j < SKY.columns; j++) {
			const x = THREE.MathUtils.lerp(SKY.x[0], SKY.x[1], (i + 0.5) / SKY.rows);
			const z = THREE.MathUtils.lerp(SKY.z[0], SKY.z[1], (j + 0.5) / SKY.columns);
			points.push(new THREE.Vector3(x, SKY.height, z));
		}
	}
	return points;
}

const LIGHTS = lightPoints();
const LAMP_LIGHTS = 2 * bays.length * LAMP_POINTS;

/** Luz que um ponto do piso recebe de um ponto de luz, sem a intensidade dele */
function lightAt(light: Readonly<THREE.Vector3>, x: number, z: number): number {
	const square = (light.x - x) ** 2 + light.y ** 2 + (light.z - z) ** 2;
	const steep = light.y / Math.sqrt(square);
	return (steep * (steep + SIDE_GLOW)) / square;
}

/** Fração da luz do piso que 1 unidade de `lightAt` representa: nas lâmpadas (r) e no céu de fora (g) */
function createLightShares(): THREE.DataTexture {
	const [columns, rows] = LIGHT_GRID;
	const data = new Uint16Array(2 * columns * rows);
	for (let j = 0; j < rows; j++) {
		for (let i = 0; i < columns; i++) {
			const x = SHADOW_AREA.low[0] + (SHADOW_AREA.size[0] * (i + 0.5)) / columns;
			const z = SHADOW_AREA.low[1] + (SHADOW_AREA.size[1] * (j + 0.5)) / rows;
			const totals = [0, 0];
			LIGHTS.forEach((light, k) => (totals[k < LAMP_LIGHTS ? 0 : 1] += lightAt(light, x, z)));
			const outside = THREE.MathUtils.smoothstep(x, ...DOORWAY);
			data[2 * (j * columns + i)] = THREE.DataUtils.toHalfFloat((1 - outside) / totals[0]);
			data[2 * (j * columns + i) + 1] = THREE.DataUtils.toHalfFloat(outside / totals[1]);
		}
	}
	const texture = new THREE.DataTexture(data, columns, rows, THREE.RGFormat, THREE.HalfFloatType);
	texture.minFilter = texture.magFilter = THREE.LinearFilter;
	texture.needsUpdate = true;
	return texture;
}

/** Junta numa só, nos eixos do chassi, as malhas que fazem sombra, sem o que é menor que `DETAIL` */
export function mergeCasters({ objects, pose }: ShadowCaster, detail = DETAIL): THREE.InstancedBufferGeometry {
	const toChassis = new THREE.Matrix4()
		.compose(pose.position as THREE.Vector3, pose.quaternion as THREE.Quaternion, new THREE.Vector3(1, 1, 1))
		.invert();
	const positions: number[] = [];
	const indices: number[] = [];
	const cells = new Map<number, number>();
	const triangles = new Set<number>();
	const matrix = new THREE.Matrix4();
	const point = new THREE.Vector3();
	/** Um vértice por célula: o primeiro que caiu nela */
	const weld = (position: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, i: number): number => {
		const { x, y, z } = point.fromBufferAttribute(position, i).applyMatrix4(matrix);
		const cell = (value: number) => Math.round(value / detail) + CELLS / 2;
		const key = (cell(x) * CELLS + cell(y)) * CELLS + cell(z);
		let vertex = cells.get(key);
		if (vertex === undefined) {
			vertex = positions.push(x, y, z) / 3 - 1;
			cells.set(key, vertex);
		}
		return vertex;
	};
	for (const object of objects) {
		object.updateWorldMatrix(true, true);
		object.traverse((child) => {
			if (!(child instanceof THREE.Mesh) || !child.castShadow) return;
			const { index, attributes } = child.geometry as THREE.BufferGeometry;
			matrix.multiplyMatrices(toChassis, child.matrixWorld);
			const welded = new Uint32Array(attributes.position.count);
			for (let i = 0; i < welded.length; i++) welded[i] = weld(attributes.position, i);
			const count = index?.count ?? welded.length;
			for (let i = 0; i < count; i += 3) {
				const a = welded[index ? index.getX(i) : i];
				const b = welded[index ? index.getX(i + 1) : i + 1];
				const c = welded[index ? index.getX(i + 2) : i + 2];
				if (a === b || b === c || c === a) continue;
				const [low, high] = [Math.min(a, b, c), Math.max(a, b, c)];
				const key = (low * MAX_VERTICES + high) * MAX_VERTICES + (a + b + c - low - high);
				if (triangles.has(key)) continue;
				triangles.add(key);
				indices.push(a, b, c);
			}
		});
	}
	const geometry = new THREE.InstancedBufferGeometry();
	geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
	geometry.setIndex(indices);
	return geometry;
}

/** `carShadow(sampler2D mapa, vec2 xz)`: fração da luz que os carros tiram de um ponto do piso, em metros */
export const CAR_SHADOW_GLSL = /* glsl */ `
	float carShadow(sampler2D shadows, vec2 world) {
		vec2 at = clamp((world - vec2(${SHADOW_AREA.low.join(", ")})) / vec2(${SHADOW_AREA.size.join(", ")}), 0.001, 0.999);
		float lost = 0.0;
		for (int bay = 0; bay < ${bays.length}; bay++) {
			lost += textureLod(shadows, vec2(at.x, (at.y + float(bay)) / ${bays.length}.0), 0.0).r;
		}
		return min(lost, 1.0);
	}
`;

const SHADER: THREE.ShaderMaterialParameters = {
	name: "CarShadows",
	vertexShader: /* glsl */ `
		uniform vec3 lights[${LIGHTS.length}];
		uniform int stride;
		varying vec2 vMap;
		varying vec3 vToLight;
		flat varying float vSky;

		void main() {
			int i = gl_InstanceID * stride + stride / 2;
			vec3 light = lights[i];
			vec3 point = (modelMatrix * vec4(position, 1.0)).xyz;
			// onde o raio de luz que passa por este ponto do carro bate no piso
			vec2 shadow = light.xz + (point.xz - light.xz) * light.y / max(light.y - point.y, 0.3);
			vToLight = vec3(light.x - shadow.x, light.y, light.z - shadow.y);
			vSky = i < ${LAMP_LIGHTS} ? 0.0 : 1.0;
			vMap = (shadow - vec2(${SHADOW_AREA.low.join(", ")})) / vec2(${SHADOW_AREA.size.join(", ")});
			// cada ponto de luz fica à frente do anterior: as partes do carro que ele já viu não contam de novo
			float order = float(gl_InstanceID + 1) / ${(LIGHTS.length + 1).toFixed(1)};
			gl_Position = vec4(2.0 * vMap - 1.0, 1.0 - 2.0 * order, 1.0);
		}
	`,
	fragmentShader: /* glsl */ `
		uniform sampler2D lightShares;
		uniform int stride;
		varying vec2 vMap;
		varying vec3 vToLight;
		flat varying float vSky;

		void main() {
			float square = dot(vToLight, vToLight);
			float steep = vToLight.y * inversesqrt(square);
			vec2 share = texture2D(lightShares, vMap).xy;
			gl_FragColor = vec4(float(stride) * mix(share.x, share.y, vSky) * steep * (steep + ${SIDE_GLOW}) / square);
		}
	`,
	side: THREE.DoubleSide,
	depthFunc: THREE.LessDepth,
	transparent: true,
	blending: THREE.CustomBlending,
	blendSrc: THREE.OneFactor,
	blendDst: THREE.OneFactor,
};

/** O carro de uma vaga como está no mapa */
interface Bay {
	readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
	readonly position: THREE.Vector3;
	readonly quaternion: THREE.Quaternion;
	objects: readonly THREE.Object3D[] | null;
	/** O carro estava andando na última vez: falta o mapa com todos os pontos de luz */
	moving: boolean;
}

/**
 * Sombra real dos carros no piso da garagem. Cada lâmpada é um tubo de quase 10 m, que um mapa de sombra comum, visto de
 * um ponto só, não representa: aqui a silhueta do carro é projetada no piso a partir de muitos pontos das lâmpadas, e
 * o mapa guarda a fração da luz que cada um tira, numa faixa por vaga. Só se refaz a do carro que se move, entra ou sai.
 */
export default class CarShadows {
	private readonly lightShares = createLightShares();
	private readonly camera = new THREE.Camera();
	private readonly clearColor = new THREE.Color();
	private readonly bays: readonly Bay[];
	/** Uma textura só: o material do piso já usa quase todas as 16 que a placa de vídeo garante */
	private readonly target: THREE.WebGLRenderTarget;

	constructor(private readonly renderer: THREE.WebGLRenderer) {
		this.target = new THREE.WebGLRenderTarget(WIDTH, HEIGHT * bays.length, {
			format: THREE.RedFormat,
			type: THREE.HalfFloatType,
		});
		this.target.scissorTest = true;
		this.bays = bays.map(() => {
			const uniforms = {
				lights: { value: LIGHTS },
				lightShares: { value: this.lightShares },
				stride: { value: 1 },
			};
			const mesh = new THREE.Mesh(
				new THREE.InstancedBufferGeometry(),
				new THREE.ShaderMaterial({ ...SHADER, uniforms }),
			);
			mesh.frustumCulled = false;
			mesh.matrixWorldAutoUpdate = false;
			return {
				mesh,
				position: new THREE.Vector3(),
				quaternion: new THREE.Quaternion(),
				objects: null,
				moving: false,
			};
		});
	}

	/** Fração da luz que cada carro tira dos pontos de `SHADOW_AREA`; ler com `CAR_SHADOW_GLSL` */
	get map(): THREE.Texture {
		return this.target.texture;
	}

	/** Compila o shader e deixa os mapas vazios */
	async compile(): Promise<void> {
		await compileMaterials(this.renderer, [this.bays[0].mesh.material], this.target);
		this.bays.forEach((_, index) => this.draw(index));
	}

	/** O carro de uma vaga neste quadro; null = nenhum */
	set(index: number, caster: ShadowCaster | null): void {
		const bay = this.bays[index];
		const { mesh, position, quaternion } = bay;
		const objects = caster?.objects ?? null;
		const changed = objects !== bay.objects;
		if (changed) {
			bay.objects = objects;
			mesh.geometry.dispose();
			mesh.geometry = caster ? mergeCasters(caster) : new THREE.InstancedBufferGeometry();
		}
		if (!caster) {
			if (changed) this.draw(index);
			return;
		}
		const { pose } = caster;
		const turn = 1 - Math.abs(quaternion.dot(pose.quaternion as THREE.Quaternion));
		const moving = !changed && (position.distanceTo(pose.position) > STILL.distance || turn > STILL.turn);
		if (!changed && !moving && !bay.moving) return;
		bay.moving = moving;
		position.copy(pose.position);
		quaternion.copy(pose.quaternion);
		mesh.matrixWorld.compose(position, quaternion, mesh.scale);
		const stride = moving ? MOVING_STRIDE : 1;
		mesh.material.uniforms.stride.value = stride;
		// lá dentro, o céu de fora não chega ao carro
		const lights = position.x > room.x[1] - 4 ? LIGHTS.length : LAMP_LIGHTS;
		mesh.geometry.instanceCount = lights / stride;
		this.draw(index);
	}

	private draw(index: number): void {
		const { renderer, camera, clearColor, target } = this;
		target.viewport.set(0, index * HEIGHT, WIDTH, HEIGHT);
		target.scissor.copy(target.viewport);
		renderer.getClearColor(clearColor);
		const clearAlpha = renderer.getClearAlpha();
		renderer.setClearColor(0x000000, 0);
		withTarget(renderer, target, () => renderer.render(this.bays[index].mesh, camera));
		renderer.setClearColor(clearColor, clearAlpha);
	}

	dispose(): void {
		for (const { mesh } of this.bays) {
			mesh.geometry.dispose();
			mesh.material.dispose();
		}
		this.target.dispose();
		this.lightShares.dispose();
	}
}
