import * as THREE from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { createFullscreenMaterial, NO_DEPTH } from "../imageTexture";
import type { SunShadows } from "../sunShadows";
import SceneMotion, { BOX_STRIDE, SHADOW_STRIDE, WHEEL_STRIDE } from "./SceneMotion";

/** Maior meio rastro, em partes da altura da imagem; também é o lado dos quadros de `tiles` */
const REACH = 1 / 30;

/** Distância à câmera (m) a partir da profundidade guardada */
const DEPTH_GLSL = /* glsl */ `
	uniform sampler2D depthMap;
	uniform vec2 clipRange; // plano de perto e de longe (m)

	float distanceOf(float depth) {
		return clipRange.x * clipRange.y / (clipRange.y - depth * (clipRange.y - clipRange.x));
	}
`;

/**
 * Meio rastro de um ponto, em pixels; z é a distância à câmera (m) e w, com o que ele pode se misturar: 1 é a paisagem,
 * de 0 a 1 o piso na sombra de um carro, e −1 um carro parado na imagem
 */
const TRAIL_GLSL = /* glsl */ `
	uniform vec2 toPixels; // de unidades da tela (−1 a 1) a pixels de meio rastro
	uniform float reach; // (px)

	vec4 trail(vec2 now, vec4 before, float away) {
		vec2 moved = (now - before.xy / max(before.w, 1e-5)) * toPixels;
		return vec4(moved * min(1.0, reach / max(length(moved), 1e-5)), away, 1.0);
	}
`;

/** O que está parado no mundo: só a câmera se mexeu */
const WORLD_TRAIL = /* glsl */ `
	varying vec2 vUv;
	uniform mat4 reproject;
	${DEPTH_GLSL}
	${TRAIL_GLSL}

	void main() {
		float depth = textureLod(depthMap, vUv, 0.0).r;
		vec2 now = 2.0 * vUv - 1.0;
		gl_FragColor = trail(now, reproject * vec4(now, 2.0 * depth - 1.0, 1.0), distanceOf(depth));
	}
`;

const BOX_VERTEX = /* glsl */ `
	attribute mat4 boxToClip;
	attribute mat4 clipToBox;
	attribute mat4 boxToPreviousClip;
	attribute float round_;
	flat varying float vRound;
	flat varying mat4 vClipToBox;
	flat varying mat4 vBoxToPreviousClip;

	void main() {
		vClipToBox = clipToBox;
		vBoxToPreviousClip = boxToPreviousClip;
		vRound = round_;
		gl_Position = boxToClip * vec4(position, 1.0);
	}
`;

/** Os pontos da imagem que estão dentro da caixa andam com ela */
const BOX_TRAIL = /* glsl */ `
	flat varying mat4 vClipToBox;
	flat varying mat4 vBoxToPreviousClip;
	flat varying float vRound;
	uniform vec2 pixel; // 1 / tamanho do alvo
	${DEPTH_GLSL}
	${TRAIL_GLSL}

	void main() {
		vec2 uv = gl_FragCoord.xy * pixel;
		float depth = textureLod(depthMap, uv, 0.0).r;
		vec2 now = 2.0 * uv - 1.0;
		vec4 place = vClipToBox * vec4(now, 2.0 * depth - 1.0, 1.0);
		place.xyz /= place.w;
		if (any(greaterThan(abs(place.xyz), vec3(1.0)))) discard;
		if (vRound > 0.0 && length(vec2(place.x, 1.0 - vRound * (1.0 - place.y))) > 1.0) discard;
		vec4 moved = trail(now, vBoxToPreviousClip * vec4(place.xyz, 1.0), distanceOf(depth));
		// quem passa depressa pela câmera borra com a paisagem; quem anda com ela, não
		gl_FragColor = vec4(moved.xyz, mix(-1.0, 1.0, smoothstep(1.0, 4.0, length(moved.xy))));
	}
`;

const SHADOW_VERTEX = /* glsl */ `
	attribute mat4 volumeToClip;
	attribute mat4 clipToBox;
	attribute vec3 sunInBox;
	flat varying mat4 vClipToBox;
	flat varying vec3 vSunInBox;

	void main() {
		vClipToBox = clipToBox;
		vSunInBox = sunInBox;
		gl_Position = volumeToClip * vec4(position, 1.0);
	}
`;

/** Quanto sol chega a cada ponto do piso que a caixa de um carro pode cobrir; grava só o w de `TRAIL_GLSL` */
const SHADOW = /* glsl */ `
	precision highp sampler2DShadow;
	flat varying mat4 vClipToBox;
	flat varying vec3 vSunInBox;
	uniform vec2 pixel;
	uniform mat4 toWorld;
	uniform sampler2DShadow shadowMaps[CASCADES];
	uniform mat4 toShadow[CASCADES];
	uniform float splits[CASCADES];
	${DEPTH_GLSL}

	float sunAt(sampler2DShadow map, vec3 spot) {
		vec2 wide = 1.5 / vec2(textureSize(map, 0));
		return 0.25 * (texture(map, spot + vec3(wide.x, 0.5 * wide.y, 0.0)) + texture(map, spot + vec3(-0.5 * wide.x, wide.y, 0.0))
			+ texture(map, spot - vec3(wide.x, 0.5 * wide.y, 0.0)) + texture(map, spot - vec3(-0.5 * wide.x, wide.y, 0.0)));
	}

	void main() {
		vec2 uv = gl_FragCoord.xy * pixel;
		float depth = textureLod(depthMap, uv, 0.0).r;
		vec4 clip = vec4(2.0 * uv - 1.0, 2.0 * depth - 1.0, 1.0);
		vec4 place = vClipToBox * clip;
		place.xyz /= place.w;
		// daqui até o sol, a caixa do carro está no caminho?
		vec3 a = (-1.0 - place.xyz) / vSunInBox, b = (1.0 - place.xyz) / vSunInBox;
		vec3 enter = min(a, b), leave = max(a, b);
		float last = min(leave.x, min(leave.y, leave.z));
		if (last < 0.0 || max(enter.x, max(enter.y, enter.z)) > last) discard;
		vec4 world = toWorld * clip;
		world /= world.w;
		float away = distanceOf(depth);
		float light = -1.0;
		#pragma unroll_loop_start
		for (int i = 0; i < 4; i++) {
			if (light < 0.0 && away < splits[ i ]) light = sunAt(shadowMaps[ i ], (toShadow[ i ] * world).xyz);
		}
		#pragma unroll_loop_end
		gl_FragColor = vec4(0.0, 0.0, 0.0, abs(light));
	}
`;

/** Maior rastro de cada quadro da imagem */
const LONGEST = /* glsl */ `
	uniform sampler2D trailMap;
	uniform vec2 tile; // lado do quadro, em partes da imagem
	varying vec2 vUv;

	void main() {
		vec2 longest = vec2(0.0);
		for (int i = 0; i < 8; i++) {
			for (int j = 0; j < 8; j++) {
				vec2 moved = textureLod(trailMap, vUv + (vec2(i, j) / 7.0 - 0.5) * tile, 0.0).xy;
				if (dot(moved, moved) > dot(longest, longest)) longest = moved;
			}
		}
		gl_FragColor = vec4(longest, 0.0, 1.0);
	}
`;

/** O maior entre um quadro e os vizinhos: um rastro pode sair do dele */
const LONGEST_NEARBY = /* glsl */ `
	uniform sampler2D longestMap;
	varying vec2 vUv;

	void main() {
		ivec2 at = ivec2(gl_FragCoord.xy);
		ivec2 last = textureSize(longestMap, 0) - 1;
		vec2 longest = vec2(0.0);
		for (int i = -1; i <= 1; i++) {
			for (int j = -1; j <= 1; j++) {
				vec2 moved = texelFetch(longestMap, clamp(at + ivec2(i, j), ivec2(0), last), 0).xy;
				if (dot(moved, moved) > dot(longest, longest)) longest = moved;
			}
		}
		gl_FragColor = vec4(longest, 0.0, 1.0);
	}
`;

/** Ruído que se espalha por igual entre pontos vizinhos (Jimenez, 2014) */
const SCATTER_GLSL = /* glsl */ `
	float scatter(vec2 p) {
		return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
	}
`;

/** Reconstrução de McGuire et al. (2012) e Guertin et al. (2013): o que passa na frente cobre, o parado continua nítido */
const GATHER = /* glsl */ `
	uniform sampler2D sceneMap;
	uniform sampler2D trailMap;
	uniform sampler2D longestMap;
	uniform vec2 pixel; // 1 / tamanho da imagem
	varying vec2 vUv;
	${SCATTER_GLSL}

	float cone(float away, float reach_) { return clamp(1.0 - away / max(reach_, 1e-3), 0.0, 1.0); }
	float disc(float away, float reach_) { return 1.0 - smoothstep(0.95 * reach_, 1.05 * reach_, away); }
	/** 1 quando a não está mais longe que b */
	float ahead(float a, float b) { return clamp(1.0 - (a - b) / (0.03 * min(a, b) + 0.03), 0.0, 1.0); }
	/** O carro não se mistura com o piso, nem o piso ao sol com a sombra dele */
	float alike(float a, float b) { return clamp(1.25 - 3.0 * abs(a - b), 0.0, 1.0); }

	/** Encosta num carro parado na imagem: o contorno já vem suavizado da cena */
	bool besideCar() {
		ivec2 size = textureSize(trailMap, 0);
		ivec2 at = ivec2(vUv * vec2(size));
		float side = min(texelFetch(trailMap, max(at - ivec2(1, 0), 0), 0).w, texelFetch(trailMap, min(at + ivec2(1, 0), size - 1), 0).w);
		float end = min(texelFetch(trailMap, max(at - ivec2(0, 1), 0), 0).w, texelFetch(trailMap, min(at + ivec2(0, 1), size - 1), 0).w);
		return min(side, end) < -0.5;
	}

	void main() {
		vec4 color = textureLod(sceneMap, vUv, 0.0);
		float noise = scatter(gl_FragCoord.xy);
		// a fronteira entre quadros se desfaz em pontos
		vec2 blurred = (vec2(noise, scatter(gl_FragCoord.yx + 17.0)) - 0.5) * 0.5 / vec2(textureSize(longestMap, 0));
		vec2 longest = textureLod(longestMap, vUv + blurred, 0.0).xy;
		vec4 own = textureLod(trailMap, vUv, 0.0);
		if (dot(longest, longest) < 0.25 || own.w < -0.5 || besideCar()) {
			gl_FragColor = color;
			return;
		}
		float ownReach = max(length(own.xy), 0.5);
		float total = 1.0 / ownReach;
		vec4 sum = color * total;
		for (int i = 0; i < SAMPLES; i++) {
			float t = mix(-1.0, 1.0, (float(i) + noise + 0.5) / float(SAMPLES + 1));
			// metade das leituras no rastro do próprio ponto, metade no de quem passa por perto
			vec2 along = (i & 1) == 0 && ownReach > 0.5 ? own.xy : longest;
			vec2 uv = vUv + t * along * pixel;
			vec4 other = textureLod(trailMap, uv, 0.0);
			float away = abs(t) * length(along);
			float otherReach = length(other.xy);
			float weight = ahead(other.z, own.z) * cone(away, otherReach) + ahead(own.z, other.z) * cone(away, ownReach)
				+ 2.0 * disc(away, ownReach) * disc(away, otherReach);
			weight *= alike(own.w, other.w);
			total += weight;
			sum += weight * textureLod(sceneMap, uv, 0.0);
		}
		gl_FragColor = sum / total;
	}
`;

const WHEEL_VERTEX = /* glsl */ `
	attribute mat4 wheelToClip;
	attribute float arc;
	varying vec3 vPlace;
	flat varying mat4 vWheelToClip;
	flat varying float vArc;

	void main() {
		vPlace = position;
		vWheelToClip = wheelToClip;
		vArc = arc;
		gl_Position = wheelToClip * vec4(position, 1.0);
	}
`;

/** A roda em movimento: a média do que cada ponto dela foi durante a exposição, seguindo o arco em volta do eixo */
const WHEEL_GATHER = /* glsl */ `
	uniform sampler2D sceneMap;
	uniform vec2 pixel;
	varying vec3 vPlace;
	flat varying mat4 vWheelToClip;
	flat varying float vArc;
	${DEPTH_GLSL}
	${SCATTER_GLSL}

	/** Espessura do que pode estar à frente do cilindro e ainda ser a roda (m) */
	const float SLACK = 0.07;
	/** Onde o aro acaba e a borracha começa (parte do raio): ela é lisa, e o giro não a muda */
	const vec2 RIM = vec2(0.79, 0.84);

	void main() {
		float rubber = smoothstep(RIM.x, RIM.y, length(vPlace.xy));
		if (rubber == 1.0) discard;
		vec2 here = gl_FragCoord.xy * pixel;
		float away = (vWheelToClip * vec4(vPlace, 1.0)).w;
		if (distanceOf(textureLod(depthMap, here, 0.0).r) < away - SLACK) discard;
		float noise = scatter(gl_FragCoord.xy) - 0.5;
		vec4 sum = vec4(0.0);
		for (int i = 0; i < SAMPLES; i++) {
			float turn = vArc * ((float(i) + 0.5 + noise) / float(SAMPLES) - 0.5);
			float c = cos(turn), s = sin(turn);
			vec4 clip = vWheelToClip * vec4(c * vPlace.x - s * vPlace.y, s * vPlace.x + c * vPlace.y, vPlace.z, 1.0);
			vec2 uv = 0.5 * clip.xy / clip.w + 0.5;
			// escondido atrás da lataria: não se sabe a cor
			if (distanceOf(textureLod(depthMap, uv, 0.0).r) < clip.w - SLACK) continue;
			sum += vec4(textureLod(sceneMap, uv, 0.0).rgb, 1.0);
		}
		if (sum.a == 0.0) discard;
		vec4 still = textureLod(sceneMap, here, 0.0);
		gl_FragColor = vec4(mix(sum.rgb / sum.a, still.rgb, rubber), still.a);
	}
`;

interface BlurQuality {
	/** Leituras por ponto */
	readonly samples: number;
	/** Lado do mapa de rastros sobre o da imagem */
	readonly scale: number;
}

/**
 * Desfoque de movimento por objeto, entre a cena e o halo. A velocidade sai da profundidade e das câmeras dos dois
 * últimos quadros; cada carro é uma caixa que a corrige, e cada roda um cilindro que borra em arco. Nenhum material da
 * cena participa. Dono dos alvos e materiais.
 */
export default class MotionBlurPass {
	/** Cena já borrada, no mesmo formato da original */
	readonly output: THREE.WebGLRenderTarget;
	private readonly trails: THREE.WebGLRenderTarget;
	private readonly longest: THREE.WebGLRenderTarget;
	private readonly nearby: THREE.WebGLRenderTarget;
	private readonly quad = new FullScreenQuad();
	private readonly camera = new THREE.Camera();
	private readonly uniforms: Record<
		"depthMap" | "sceneMap" | "trailMap" | "longestMap" | "clipRange" | "toPixels" | "reach" | "reproject",
		THREE.IUniform
	>;
	private readonly trailPixel = { value: new THREE.Vector2() };
	private readonly pixel = { value: new THREE.Vector2() };
	private readonly tile = { value: new THREE.Vector2() };
	private readonly worldTrail: THREE.ShaderMaterial;
	private readonly findLongest: THREE.ShaderMaterial;
	private readonly findNearby: THREE.ShaderMaterial;
	private readonly gather: THREE.ShaderMaterial;
	private readonly boxes: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
	private readonly wheels: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
	/** Sombras dos carros; sem sol, não há */
	private readonly shadows: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial> | null = null;
	private readonly boxData: THREE.InstancedInterleavedBuffer;
	private readonly shadowData: THREE.InstancedInterleavedBuffer;
	private readonly wheelData: THREE.InstancedInterleavedBuffer;

	constructor(
		private readonly motion: SceneMotion,
		private readonly quality: BlurQuality,
		scene: THREE.WebGLRenderTarget,
		private readonly sceneCamera: THREE.PerspectiveCamera,
		private readonly sunShadows: SunShadows | null,
	) {
		const options = { type: THREE.HalfFloatType, depthBuffer: false };
		const exact = { ...options, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter } as const;
		this.output = new THREE.WebGLRenderTarget(1, 1, options);
		this.output.texture.name = "MotionBlurPass.cena";
		this.trails = new THREE.WebGLRenderTarget(1, 1, exact);
		this.longest = new THREE.WebGLRenderTarget(1, 1, exact);
		this.nearby = new THREE.WebGLRenderTarget(1, 1, exact);
		this.uniforms = {
			depthMap: { value: scene.depthTexture },
			sceneMap: { value: scene.texture },
			trailMap: { value: this.trails.texture },
			longestMap: { value: this.nearby.texture },
			clipRange: { value: new THREE.Vector2() },
			toPixels: { value: new THREE.Vector2() },
			reach: { value: 0 },
			reproject: { value: motion.reproject },
		};
		const { uniforms } = this;
		this.worldTrail = createFullscreenMaterial(WORLD_TRAIL, uniforms);
		this.findLongest = createFullscreenMaterial(LONGEST, { trailMap: uniforms.trailMap, tile: this.tile });
		this.findNearby = createFullscreenMaterial(LONGEST_NEARBY, { longestMap: { value: this.longest.texture } });
		this.gather = createFullscreenMaterial(GATHER, { ...uniforms, pixel: this.pixel });
		this.gather.defines = { SAMPLES: quality.samples };

		this.boxData = new THREE.InstancedInterleavedBuffer(motion.boxes, BOX_STRIDE);
		this.boxes = createInstances(new THREE.BoxGeometry(2, 2, 2), this.boxData, {
			boxToClip: [16, 0],
			clipToBox: [16, 16],
			boxToPreviousClip: [16, 32],
			round_: [1, 48],
		});
		// de dentro da caixa (câmera na cabine) só se vê o lado de trás dela
		this.boxes.material = createVolumeMaterial(BOX_VERTEX, BOX_TRAIL, THREE.BackSide, {
			...uniforms,
			pixel: this.trailPixel,
		});
		this.shadowData = new THREE.InstancedInterleavedBuffer(motion.shadows, SHADOW_STRIDE);
		if (sunShadows) {
			const { lights, splits } = sunShadows;
			this.shadows = createInstances(new THREE.BoxGeometry(2, 2, 2), this.shadowData, {
				volumeToClip: [16, 0],
				clipToBox: [16, 16],
				sunInBox: [3, 32],
			});
			const material = createVolumeMaterial(SHADOW_VERTEX, SHADOW, THREE.BackSide, {
				depthMap: uniforms.depthMap,
				clipRange: uniforms.clipRange,
				pixel: this.trailPixel,
				toWorld: { value: motion.toWorld },
				shadowMaps: { value: lights.map(() => null) },
				toShadow: { value: lights.map(({ shadow }) => shadow.matrix) },
				splits: { value: splits },
			});
			material.defines = { CASCADES: lights.length };
			// o rastro fica; de duas sombras, vale a mais escura
			material.blending = THREE.CustomBlending;
			material.blendSrc = THREE.ZeroFactor;
			material.blendDst = THREE.OneFactor;
			material.blendEquationAlpha = THREE.MinEquation;
			this.shadows.material = material;
		}
		this.wheelData = new THREE.InstancedInterleavedBuffer(motion.wheels, WHEEL_STRIDE);
		const cylinder = new THREE.CylinderGeometry(1, 1, 2, 48).rotateX(Math.PI / 2);
		this.wheels = createInstances(cylinder, this.wheelData, { wheelToClip: [16, 0], arc: [1, 16] });
		this.wheels.material = createVolumeMaterial(WHEEL_VERTEX, WHEEL_GATHER, THREE.FrontSide, {
			...uniforms,
			pixel: this.pixel,
		});
		this.wheels.material.defines = { SAMPLES: 2 * quality.samples };
	}

	/** Para compilar antes de usar, cada um com o alvo em que desenha */
	get materials(): readonly (readonly [THREE.ShaderMaterial, THREE.WebGLRenderTarget])[] {
		return [
			[this.worldTrail, this.trails],
			[this.boxes.material, this.trails],
			...(this.shadows ? [[this.shadows.material, this.trails] as const] : []),
			[this.findLongest, this.longest],
			[this.findNearby, this.nearby],
			[this.gather, this.output],
			[this.wheels.material, this.output],
		];
	}

	setSize(width: number, height: number): void {
		const { scale } = this.quality;
		this.output.setSize(width, height);
		this.trails.setSize(Math.ceil(width * scale), Math.ceil(height * scale));
		const side = height * REACH;
		const [columns, rows] = [Math.ceil(width / side), Math.ceil(height / side)];
		this.longest.setSize(columns, rows);
		this.nearby.setSize(columns, rows);
		this.pixel.value.set(1 / width, 1 / height);
		this.trailPixel.value.set(1 / this.trails.width, 1 / this.trails.height);
		this.tile.value.set(1 / columns, 1 / rows);
		this.uniforms.reach.value = side;
	}

	/** Borra a cena; só chamar com `motion.active` e a profundidade guardada */
	render(renderer: THREE.WebGLRenderer): void {
		const { motion, uniforms, output, sceneCamera } = this;
		uniforms.clipRange.value.set(sceneCamera.near, sceneCamera.far);
		// metade para cada lado do ponto, e a tela tem 2 unidades
		uniforms.toPixels.value.set(output.width, output.height).multiplyScalar(0.25 * motion.exposure);
		const { autoClear } = renderer;
		renderer.autoClear = false;
		this.fill(renderer, this.worldTrail, this.trails);
		this.drawShadows(renderer);
		this.drawInstances(renderer, this.boxes, this.boxData, motion.boxCount);
		this.fill(renderer, this.findLongest, this.longest);
		this.fill(renderer, this.findNearby, this.nearby);
		this.fill(renderer, this.gather, output);
		this.drawInstances(renderer, this.wheels, this.wheelData, motion.wheelCount);
		renderer.autoClear = autoClear;
	}

	/** Os carros entram depois: o que é deles não é piso */
	private drawShadows(renderer: THREE.WebGLRenderer): void {
		const { shadows, sunShadows, shadowData, motion } = this;
		if (!shadows || !sunShadows || sunShadows.sun.intensity === 0) return;
		const maps = shadows.material.uniforms.shadowMaps.value as (THREE.Texture | null)[];
		for (let i = 0; i < maps.length; i++) {
			const { map } = sunShadows.lights[i].shadow;
			if (!map) return;
			maps[i] = map.depthTexture;
		}
		this.drawInstances(renderer, shadows, shadowData, motion.shadowCount);
	}

	/** Desenha sobre a imagem já borrada, atrás do que estiver na frente */
	drawSharp(renderer: THREE.WebGLRenderer, mesh: NonNullable<SceneMotion["sharp"]>): void {
		const { depthMap } = mesh.material.uniforms;
		const { autoClear } = renderer;
		depthMap.value = this.uniforms.depthMap.value;
		renderer.autoClear = false;
		renderer.setRenderTarget(this.output);
		renderer.render(mesh, this.sceneCamera);
		renderer.autoClear = autoClear;
		depthMap.value = NO_DEPTH;
	}

	private fill(renderer: THREE.WebGLRenderer, material: THREE.Material, target: THREE.WebGLRenderTarget): void {
		this.quad.material = material;
		renderer.setRenderTarget(target);
		// a imagem cobre tudo, mas sem limpar a placa do celular leria antes a anterior
		renderer.clearColor();
		this.quad.render(renderer);
	}

	/** Desenha por cima do alvo em uso */
	private drawInstances(
		renderer: THREE.WebGLRenderer,
		mesh: THREE.Mesh<THREE.InstancedBufferGeometry>,
		data: THREE.InstancedInterleavedBuffer,
		count: number,
	): void {
		if (count === 0) return;
		data.clearUpdateRanges();
		data.addUpdateRange(0, count * data.stride);
		data.needsUpdate = true;
		mesh.geometry.instanceCount = count;
		renderer.render(mesh, this.camera);
	}

	dispose(): void {
		for (const target of [this.output, this.trails, this.longest, this.nearby]) target.dispose();
		for (const [material] of this.materials) material.dispose();
		this.boxes.geometry.dispose();
		this.shadows?.geometry.dispose();
		this.wheels.geometry.dispose();
		this.quad.dispose();
	}
}

/** Cópias de uma forma, com os números de cada uma num buffer só: nome → quantos e a partir de onde */
function createInstances(
	shape: THREE.BufferGeometry,
	data: THREE.InstancedInterleavedBuffer,
	attributes: Record<string, readonly [number, number]>,
): THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial> {
	data.setUsage(THREE.DynamicDrawUsage);
	const geometry = new THREE.InstancedBufferGeometry();
	geometry.setIndex(shape.index);
	geometry.setAttribute("position", shape.attributes.position);
	for (const [name, [size, offset]] of Object.entries(attributes))
		geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(data, size, offset));
	const mesh = new THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>(geometry);
	mesh.frustumCulled = false;
	return mesh;
}

function createVolumeMaterial(
	vertexShader: string,
	fragmentShader: string,
	side: THREE.Side,
	uniforms: Record<string, THREE.IUniform>,
): THREE.ShaderMaterial {
	return new THREE.ShaderMaterial({
		vertexShader,
		fragmentShader,
		side,
		uniforms,
		depthTest: false,
		depthWrite: false,
		toneMapped: false,
	});
}
