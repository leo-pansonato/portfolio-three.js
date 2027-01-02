import * as THREE from "three";
import { CSM, CSMParameters } from "three/addons/csm/CSM.js";
import { CSMHelper } from "three/addons/csm/CSMHelper.js";
import type { Sun } from "../components/Environment";
import GameComponent from "../components/GameComponent";
import { disposeObjects } from "../render/disposeObjects";
import { updateShadowView } from "../render/shadowView";
import type { SunShadows } from "../render/sunShadows";
import { devMode } from "./DevModeManager";

interface CSMConfig extends CSMParameters {
	shadowRadius: number;
	/** Deslocamento ao longo da normal, em texels da cascata (cresce com a largura de cada uma). */
	shadowNormalBiasTexels: number;
	/** Fim de cada cascata em metros a partir da câmera; o último valor é o `maxFar`. */
	cascadeSplits: readonly number[];
}
/**
 * As cascatas de longe são refeitas uma por quadro, em rodízio: o mapa e a matriz dele envelhecem juntos, então a sombra
 * continua no lugar. Com a câmera andando ou girando mais que isto num quadro, todas de uma vez.
 */
const FAR_CASCADES = 2;
const JUMP = { distance: 4, cosine: Math.cos(THREE.MathUtils.degToRad(3)) };

/** Onde o shader do CSM escolhe a cascata de um ponto */
const IN_CASCADE = "if( linearDepth >= csmx";

/** Com o sol apagado (garagem), o shader não calcula nada dele. Chamar depois de criar o CSM, que troca o trecho */
function skipDarkSun(): void {
	const chunk = THREE.ShaderChunk.lights_fragment_begin;
	if (!chunk.includes(IN_CASCADE)) throw new Error("O CSM do Three.js mudou: reveja src/managers/LightingManager.ts");
	THREE.ShaderChunk.lights_fragment_begin = chunk.replace(
		IN_CASCADE,
		"if( directLight.color.r > 0.0 && linearDepth >= csmx",
	);
}

/** As cinco leituras suaves de cada sombra, no shader do Three.js */
const SOFT_TAPS =
	/shadow = \(\s*(?:texture\( shadowMap, vec3\( shadowCoord\.xy \+ vogelDiskSample\( \d, 5, phi \)[^;]*)\) \* 0\.2;/;

/** No celular, três leituras por ponto em vez de cinco. Vale para todos os materiais compilados depois */
function useFewerTaps(): void {
	const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
	const tap = (i: number) =>
		`texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( ${i}, 3, phi ) * radius, shadowCoord.z ) )`;
	const lighter = chunk.replace(SOFT_TAPS, `shadow = ( ${[0, 1, 2].map(tap).join(" + ")} ) / 3.0;`);
	if (lighter === chunk && !chunk.includes("vogelDiskSample( 0, 3, phi )"))
		throw new Error("As sombras do Three.js mudaram: reveja src/managers/LightingManager.ts");
	THREE.ShaderChunk.shadowmap_pars_fragment = lighter;
}

/** Mapa de sombra como o que o Three.js cria, com um canal de cor em vez de quatro: ninguém lê a cor, só a profundidade */
function createShadowMap(size: number): THREE.WebGLRenderTarget {
	const depthTexture = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);
	depthTexture.compareFunction = THREE.LessEqualCompare;
	depthTexture.minFilter = depthTexture.magFilter = THREE.LinearFilter;
	return new THREE.WebGLRenderTarget(size, size, { format: THREE.RedFormat, depthTexture });
}

/**
 * Gerenciador de iluminação com CSM
 */
export default class LightingManager extends GameComponent {
	private scene: THREE.Scene;
	private camera: THREE.PerspectiveCamera;
	private csm: CSM | null = null;
	private csmHelper: CSMHelper | null = null;
	/** `onBeforeCompile` próprio de cada material já configurado: o do CSM ocupa o lugar dele e sobrevive ao cache de modelos */
	private readonly ownHooks = new WeakMap<THREE.Material, THREE.Material["onBeforeCompile"] | null>();
	/** Campo de visão e proporção para os quais as cascatas foram calculadas */
	private frustumFov = 0;
	private frustumAspect = 0;
	/** Vez de cada cascata de longe (ver `FAR_CASCADES`) */
	private frame = 0;
	/** Posição e direção da câmera nas últimas sombras de longe; um salto refaz todas */
	private readonly seenFrom = new THREE.Vector3(Infinity);
	private readonly seenAlong = new THREE.Vector3();
	private readonly cameraPosition = new THREE.Vector3();
	private readonly cameraDirection = new THREE.Vector3();

	/**
	 * Escala SI (ADR-0002). A luz do sol (cor, intensidade e direção) vem do céu em uso.
	 */
	private readonly config: CSMConfig = {
		cascades: 4,
		cascadeSplits: [10, 26, 64, 200],
		maxFar: 200,
		mode: "custom",
		shadowMapSize: 2048,
		shadowBias: -0.00005,
		shadowNormalBiasTexels: 1.5,
		shadowRadius: 2,
		lightMargin: 50,
		lightNear: 1,
		lightFar: 600,
	};

	/**
	 * @param sun consultado a cada quadro
	 * @param light para o celular: três cascatas em vez de quatro, e menos leituras por ponto
	 */
	constructor(
		scene: THREE.Scene,
		camera: THREE.PerspectiveCamera,
		private readonly sun: Readonly<Sun>,
		light = false,
	) {
		super();
		if (light) {
			this.config.cascades = 3;
			this.config.cascadeSplits = [14, 64, 200];
			useFewerTaps();
		}
		this.scene = scene;
		this.camera = camera;
		this.setupCSM();
		this.scene.addEventListener("childadded", this.onChildAdded);
		this.scene.addEventListener("childremoved", this.onChildRemoved);

		devMode.subscribe("lighting-manager", (enabled) => this.enableHelper(enabled));
	}

	/**
	 * Configura o CSM do Three.js
	 */
	private setupCSM(): void {
		const { cascades, maxFar, shadowMapSize, shadowBias, shadowRadius, mode, lightNear, lightFar, lightMargin } =
			this.config;

		this.csm = new CSM({
			maxFar,
			cascades: cascades,
			mode,
			customSplitsCallback: (_cascades, _near, far, breaks) => {
				for (const split of this.config.cascadeSplits) breaks.push(Math.min(split / far, 1));
			},
			parent: this.scene,
			shadowMapSize,
			lightDirection: this.sun.direction.clone().negate(),
			lightIntensity: this.sun.intensity,
			lightNear,
			lightFar,
			lightMargin,
			camera: this.camera,
		});
		skipDarkSun();
		this.csm.fade = true;

		this.csm.lights.forEach((light) => {
			light.shadow.bias = shadowBias ?? 0;
			light.shadow.radius = shadowRadius;
		});
		this.createShadowMaps();
		this.updateFrustums();
	}

	/**
	 * Configura todos os materiais da cena para usar CSM
	 * Deve ser chamado após criar objetos ou ao carregar novos modelos
	 */
	setupCSMMaterials(root: THREE.Object3D = this.scene): void {
		this.forEachMaterial(root, (material) => this.setupMaterial(material));
	}

	/** Objetos adicionados à cena depois da inicialização (ex.: veículos carregados) também recebem o CSM. */
	private onChildAdded = (event: { child: THREE.Object3D }): void => {
		this.setupCSMMaterials(event.child);
	};

	private onChildRemoved = (event: { child: THREE.Object3D }): void => {
		this.forEachMaterial(event.child, (material) => this.csm?.shaders.delete(material));
	};

	private forEachMaterial(root: THREE.Object3D, callback: (material: THREE.Material) => void): void {
		root.traverse((object) => {
			if (object instanceof THREE.Mesh) {
				const materials = Array.isArray(object.material) ? object.material : [object.material];
				for (const material of materials) {
					if (material) callback(material);
				}
			}
		});
	}

	/**
	 * Atualiza as cascatas; chamar depois da câmera, com a pose e o campo de visão deste quadro
	 */
	update(_deltaTime: number): void {
		if (this.csm) {
			for (const light of this.csm.lights) {
				light.color.copy(this.sun.color);
				light.intensity = this.sun.intensity;
			}
			this.csm.lightDirection.copy(this.sun.direction).negate();
			this.camera.updateMatrixWorld();
			// zoom e troca de câmera: tolerância de 2% para as cascatas não oscilarem durante a transição
			const fovChange = Math.abs(this.camera.fov / this.frustumFov - 1);
			const aspectChange = Math.abs(this.camera.aspect / this.frustumAspect - 1);
			if (fovChange > 0.02 || aspectChange > 0.02) this.updateFrustums();
			this.csm.update();
			updateShadowView(this.camera);
			this.scheduleShadows(this.csm.lights);
		}

		if (this.csmHelper && devMode.isEnabled()) {
			this.csmHelper.update();
		}
	}

	/** Diz quais mapas de sombra o próximo desenho refaz */
	private scheduleShadows(lights: readonly THREE.DirectionalLight[]): void {
		// sem sol (garagem), nenhum mapa é refeito; quando ele volta, todos
		if (this.sun.intensity === 0) {
			for (const { shadow } of lights) {
				shadow.autoUpdate = false;
				if (!shadow.map) shadow.needsUpdate = true;
			}
			this.seenFrom.setScalar(Infinity);
			return;
		}
		const { camera, seenFrom, seenAlong, cameraPosition, cameraDirection } = this;
		cameraPosition.setFromMatrixPosition(camera.matrixWorld);
		camera.getWorldDirection(cameraDirection);
		const jumped =
			!(cameraPosition.distanceTo(seenFrom) < JUMP.distance) || cameraDirection.dot(seenAlong) < JUMP.cosine;
		seenFrom.copy(cameraPosition);
		seenAlong.copy(cameraDirection);
		const turn = this.frame++ % FAR_CASCADES;
		lights.forEach(({ shadow }, i) => {
			const far = i - (lights.length - FAR_CASCADES);
			shadow.autoUpdate = far < 0;
			// sem mapa: foi descartado, ou ainda não existe
			if (far === turn || jumped || !shadow.map) shadow.needsUpdate = true;
		});
	}

	/** O sol e os mapas de sombra dele, para quem os lê fora dos materiais; null depois de `dispose` */
	get sunShadows(): SunShadows | null {
		const { csm, sun, config } = this;
		return csm && { sun, lights: csm.lights, splits: config.cascadeSplits };
	}

	/**
	 * Configura um material iluminado para usar CSM, mantendo o `onBeforeCompile` próprio dele (quem o usa
	 * também precisa de um `customProgramCacheKey` próprio); materiais sem luz ficam como estão
	 */
	setupMaterial(material: THREE.Material): void {
		if (!this.csm || this.csm.shaders.has(material) || !(material instanceof THREE.MeshStandardMaterial)) return;
		let own = this.ownHooks.get(material);
		if (own === undefined) {
			own = Object.hasOwn(material, "onBeforeCompile") ? material.onBeforeCompile : null;
			this.ownHooks.set(material, own);
		}
		this.csm.setupMaterial(material);
		if (own) {
			const csmHook = material.onBeforeCompile;
			material.onBeforeCompile = (shader, renderer) => {
				csmHook.call(material, shader, renderer);
				own?.call(material, shader, renderer);
			};
		}
		material.needsUpdate = true;
	}

	/**
	 * Habilita helper visual
	 */
	private enableHelper(enabled: boolean): void {
		if (this.csmHelper) {
			disposeObjects([this.csmHelper]);
			this.csmHelper = null;
		}

		if (enabled && this.csm) {
			this.csmHelper = new CSMHelper(this.csm);
			this.csmHelper.visible = true;
			this.scene.add(this.csmHelper);
		}
	}

	/**
	 * Recalcula as cascatas para o campo de visão e a proporção atuais da câmera
	 */
	updateFrustums(): void {
		if (!this.csm) return;
		this.frustumFov = this.camera.fov;
		this.frustumAspect = this.camera.aspect;
		this.csm.updateFrustums();

		const { shadowMapSize = 2048, shadowNormalBiasTexels } = this.config;
		for (const light of this.csm.lights) {
			const texel = (light.shadow.camera.right - light.shadow.camera.left) / shadowMapSize;
			light.shadow.normalBias = texel * shadowNormalBiasTexels;
		}
	}

	private createShadowMaps(): void {
		const { shadowMapSize = 2048 } = this.config;
		for (const { shadow } of this.csm!.lights) {
			shadow.map = createShadowMap(shadowMapSize);
			shadow.needsUpdate = true;
		}
	}

	/** Lado de cada mapa de sombra (px) */
	setShadowMapSize(size: number): void {
		if (size === this.config.shadowMapSize || !this.csm) return;
		this.config.shadowMapSize = size;
		this.csm.shadowMapSize = size;
		for (const { shadow } of this.csm.lights) {
			shadow.mapSize.set(size, size);
			shadow.map?.depthTexture?.dispose();
			shadow.dispose();
		}
		this.createShadowMaps();
		this.updateFrustums();
	}

	/** Até onde há sombra (m); só as duas últimas cascatas mudam */
	setShadowDistance(distance: number): void {
		const { config, csm } = this;
		if (distance === config.maxFar || !csm) return;
		config.cascadeSplits = [
			...config.cascadeSplits.slice(0, -2),
			Math.round(4.525 * Math.sqrt(distance)),
			distance,
		];
		config.maxFar = csm.maxFar = distance;
		for (const light of csm.lights) light.shadow.camera.far = Math.max(600, 3 * distance);
		this.updateFrustums();
	}

	/**
	 * Remove luzes e helper da cena, libera shadow maps e desfaz o CSM dos materiais
	 */
	dispose(): void {
		devMode.unsubscribe("lighting-manager");
		this.scene.removeEventListener("childadded", this.onChildAdded);
		this.scene.removeEventListener("childremoved", this.onChildRemoved);
		this.enableHelper(false);

		if (this.csm) {
			this.csm.remove();
			for (const light of this.csm.lights) light.dispose();
			this.csm.dispose();
			this.csm = null;
		}
	}
}
