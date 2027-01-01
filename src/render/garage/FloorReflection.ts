import * as THREE from "three";
import { withTarget } from "../gpuWarmup";
import { MIRROR_LAYER } from "../layers";

/** Abertura do reflexo por unidade de aspereza ao quadrado: a do brilho GGX, um pouco mais fechada (tangente) */
const SPREAD = 0.8;

/** Raio das peças que o reflexo deixa de fora (m) */
const SMALL = 0.15;

/** Câmera e carros que se mexem menos que isto num quadro estão parados (m, e partes de um giro) */
const STILL = 0.0005;
/** Parada, a imagem é refeita a cada tantos quadros, pelo que muda sem se mover: luzes e a varredura da entrada */
const REFRESH = 8;

interface Place {
	readonly object: THREE.Object3D;
	readonly position: THREE.Vector3;
	readonly quaternion: THREE.Quaternion;
}

/** Valores que o material do piso lê */
export interface MirrorUniforms {
	readonly carMirror: THREE.IUniform<THREE.Texture | null>;
	readonly carMirrorDepth: THREE.IUniform<THREE.Texture | null>;
	/** Do mundo à tela da câmera espelhada */
	readonly mirrorToClip: THREE.IUniform<THREE.Matrix4>;
	/** Planos de perto e de longe (m), pontos por unidade de tangente e 1 com reflexo */
	readonly mirrorView: THREE.IUniform<THREE.Vector4>;
}

/**
 * `carReflection(ponto do piso, relevo em x e z, aspereza)`: cor que o piso vê dos carros, já multiplicada pela
 * cobertura (0–1) em `a`
 */
export const MIRROR_GLSL = /* glsl */ `
	uniform sampler2D carMirror;
	uniform sampler2D carMirrorDepth;
	uniform mat4 mirrorToClip;
	uniform vec4 mirrorView;

	/** Quanto o raio anda do piso até o carro (m); negativo = não acha carro */
	float mirrorTravel(vec2 uv, float floorAway) {
		float depth = textureLod(carMirrorDepth, uv, 0.0).r;
		if (depth >= 1.0) return -1.0;
		return mirrorView.x * mirrorView.y / (mirrorView.y - depth * (mirrorView.y - mirrorView.x)) - floorAway;
	}

	vec4 carReflection(vec3 world, vec2 bump, float roughness_) {
		if (mirrorView.w == 0.0) return vec4(0.0);
		vec4 clip = mirrorToClip * vec4(world.x, 0.0, world.z, 1.0);
		vec2 uv = 0.5 * clip.xy / clip.w + 0.5;
		vec2 size = vec2(textureSize(carMirror, 0));
		float cone = ${SPREAD.toFixed(2)} * roughness_ * roughness_;
		// pontos da imagem espelhada por metro, na distância do piso
		float scale = mirrorView.z / clip.w;
		// a altura do que se reflete em volta do ponto: junto ao pneu o reflexo é nítido, e se desfaz com a distância
		float total = 0.0;
		float travel = 0.0;
		for (int i = 0; i < 11; i++) {
			// em espiral, e com menos peso longe: a borda da silhueta não aparece como um degrau
			float aside = sqrt(float(i) / 10.0);
			vec2 way = vec2(cos(2.4 * float(i)), sin(2.4 * float(i)));
			float found = mirrorTravel(uv + way * aside * vec2(0.4, 0.25) * scale / size, clip.w);
			float weight = found > 0.0 ? 1.02 - aside * aside : 0.0;
			total += weight;
			travel += weight * found;
		}
		if (total == 0.0) return vec4(0.0);
		travel /= total;
		float radius = travel * cone * mirrorView.z / (clip.w + travel);
		float level = max(0.0, log2(radius) - 0.4);
		vec2 center = uv + bump * travel * 0.5 * scale / size;
		vec4 sum = vec4(0.0);
		// de raspão, a mancha de um reflexo áspero é mais alta que larga
		for (int i = 0; i < 6; i++) {
			vec2 at = vec2(0.9 * (float(i & 1) - 0.5), (float(i) - 2.5) * 0.75) * radius;
			vec4 seen = textureLod(carMirror, center + at / size, level);
			sum += vec4(seen.rgb, min(seen.a, 1.0));
		}
		return sum / 6.0;
	}
`;

/**
 * Reflexo planar dos carros no piso da garagem: só eles são desenhados de novo, vistos por uma câmera espelhada; as
 * paredes e as lâmpadas já vêm do mapa de ambiente. Os níveis menores da imagem fazem o desfoque do piso áspero.
 * Dono do alvo.
 */
export default class FloorReflection {
	readonly uniforms: MirrorUniforms = {
		carMirror: { value: null },
		carMirrorDepth: { value: null },
		mirrorToClip: { value: new THREE.Matrix4() },
		mirrorView: { value: new THREE.Vector4(0.1, 1000, 1, 0) },
	};
	private target: THREE.WebGLRenderTarget | null = null;
	private readonly camera = new THREE.PerspectiveCamera();
	/** O carro de cada vaga, com a pose de cada parte na última imagem */
	private readonly mirrored = new Map<number, { objects: readonly THREE.Object3D[]; places: Place[] }>();
	private readonly seenFrom = new THREE.Matrix4();
	private readonly seenThrough = new THREE.Matrix4();
	/** Quadros desde a última imagem */
	private age = Infinity;
	private readonly size = new THREE.Vector2();
	private readonly clearColor = new THREE.Color();
	/** Lado da imagem espelhada sobre o da tela; 0 = sem reflexo */
	private scale = 0;

	constructor(
		private readonly renderer: THREE.WebGLRenderer,
		private readonly scene: THREE.Scene,
	) {
		this.camera.matrixAutoUpdate = this.camera.matrixWorldAutoUpdate = false;
		this.camera.layers.set(MIRROR_LAYER);
	}

	/** @param scale lado da imagem espelhada sobre o da tela; 0 desliga */
	setScale(scale: number): void {
		if (scale === this.scale) return;
		this.scale = scale;
		this.release();
	}

	/** O carro de uma vaga neste quadro; null = nenhum */
	set(bay: number, objects: readonly THREE.Object3D[] | null): void {
		if (!objects) {
			if (this.mirrored.delete(bay)) this.age = Infinity;
			return;
		}
		if (this.mirrored.get(bay)?.objects === objects) return;
		this.age = Infinity;
		const places = objects.map((object) => ({
			object,
			position: object.position.clone(),
			quaternion: object.quaternion.clone(),
		}));
		this.mirrored.set(bay, { objects, places });
		for (const object of objects) object.traverse(reflectIfVisible);
	}

	/** Desenha os carros espelhados para a imagem que `camera` vai fazer */
	render(camera: THREE.PerspectiveCamera): void {
		const { renderer, scene, size, uniforms } = this;
		const view = uniforms.mirrorView.value;
		const shown = view.w === 1;
		view.w = 0;
		// sob a madrugada da abertura, a garagem não aparece
		if (this.scale === 0 || this.mirrored.size === 0 || !camera.layers.isEnabled(0)) return;
		for (const child of scene.children) {
			if (!(child instanceof THREE.Light)) continue;
			// só o desenho da cena cria os mapas de sombra: antes do primeiro, os shaders não têm o que ler
			if (child.castShadow && !child.shadow?.map) return;
			// as luzes contam na chave dos shaders: a câmera espelhada precisa vê-las
			child.layers.enable(MIRROR_LAYER);
		}
		renderer.getDrawingBufferSize(size).multiplyScalar(this.scale).ceil();
		const target = (this.target ??= this.createTarget());
		if (target.width !== size.x || target.height !== size.y) {
			target.setSize(size.x, size.y);
			this.age = Infinity;
		}

		camera.updateMatrixWorld();
		// parada, a garagem quase não paga o reflexo
		const moved = this.hasMoved(camera);
		if (!moved && shown && ++this.age < REFRESH) {
			view.w = 1;
			return;
		}
		this.age = 0;
		const { matrixWorld, projectionMatrix, projectionMatrixInverse } = this.camera;
		matrixWorld.copy(camera.matrixWorld);
		mirror(matrixWorld);
		this.camera.matrixWorldInverse.copy(matrixWorld).invert();
		projectionMatrix.copy(camera.projectionMatrix);
		// o espelho inverte a esquerda e a direita da câmera: a imagem sai com a direita trocada
		projectionMatrixInverse.copy(camera.projectionMatrixInverse);
		uniforms.mirrorToClip.value.multiplyMatrices(projectionMatrix, this.camera.matrixWorldInverse);
		view.set(camera.near, camera.far, 0.5 * size.y * projectionMatrix.elements[5], 1);

		renderer.getClearColor(this.clearColor);
		const clearAlpha = renderer.getClearAlpha();
		const { autoUpdate } = renderer.shadowMap;
		renderer.shadowMap.autoUpdate = false;
		renderer.setClearColor(0x000000, 0);
		withTarget(renderer, target, () => {
			renderer.clear();
			renderer.render(scene, this.camera);
		});
		renderer.setClearColor(this.clearColor, clearAlpha);
		renderer.shadowMap.autoUpdate = autoUpdate;
	}

	/** Guarda as poses de agora e diz se alguma mudou desde a última imagem */
	private hasMoved(camera: THREE.PerspectiveCamera): boolean {
		const { seenFrom, seenThrough, mirrored } = this;
		let moved = !isClose(seenFrom, camera.matrixWorld) || !isClose(seenThrough, camera.projectionMatrix);
		for (const { places } of mirrored.values()) {
			for (const { object, position, quaternion } of places) {
				const turn = 1 - Math.abs(quaternion.dot(object.quaternion));
				moved ||= position.distanceTo(object.position) > STILL || turn > STILL * STILL;
			}
		}
		if (!moved) return false;
		seenFrom.copy(camera.matrixWorld);
		seenThrough.copy(camera.projectionMatrix);
		for (const { places } of mirrored.values()) {
			for (const { object, position, quaternion } of places) {
				position.copy(object.position);
				quaternion.copy(object.quaternion);
			}
		}
		return true;
	}

	private createTarget(): THREE.WebGLRenderTarget {
		const target = new THREE.WebGLRenderTarget(this.size.x, this.size.y, {
			type: THREE.HalfFloatType,
			generateMipmaps: true,
			minFilter: THREE.LinearMipmapLinearFilter,
		});
		target.texture.name = "FloorReflection";
		target.depthTexture = new THREE.DepthTexture(this.size.x, this.size.y, THREE.UnsignedIntType);
		this.uniforms.carMirror.value = target.texture;
		this.uniforms.carMirrorDepth.value = target.depthTexture;
		return target;
	}

	private release(): void {
		this.target?.depthTexture?.dispose();
		this.target?.dispose();
		this.target = null;
		this.age = Infinity;
		this.uniforms.carMirror.value = this.uniforms.carMirrorDepth.value = null;
	}

	dispose(): void {
		this.release();
		this.mirrored.clear();
	}
}

function isClose(a: THREE.Matrix4, b: THREE.Matrix4): boolean {
	for (let i = 0; i < 16; i++) if (Math.abs(a.elements[i] - b.elements[i]) > STILL) return false;
	return true;
}

/** Peças miúdas somem no piso fosco */
function reflectIfVisible(object: THREE.Object3D): void {
	if (!(object instanceof THREE.Mesh)) return;
	const geometry = object.geometry as THREE.BufferGeometry;
	if (!geometry.boundingSphere) geometry.computeBoundingSphere();
	if (geometry.boundingSphere!.radius * object.matrixWorld.getMaxScaleOnAxis() < SMALL) return;
	object.layers.enable(MIRROR_LAYER);
}

/** Espelha a pose de uma câmera no plano y = 0, trocando também a direita dela para a pose continuar sem inversão */
function mirror(pose: THREE.Matrix4): void {
	const e = pose.elements;
	for (const column of [0, 4, 8, 12]) e[column + 1] *= -1;
	for (let row = 0; row < 3; row++) e[row] *= -1;
}
