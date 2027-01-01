import * as THREE from "three";
import { CSM, CSMParameters } from "three/addons/csm/CSM.js";
import { CSMHelper } from "three/addons/csm/CSMHelper.js";
import GameComponent from "../components/GameComponent";
import { disposeObjects } from "../render/disposeObjects";
import { devMode } from "./DevModeManager";

interface CSMConfig extends CSMParameters {
	shadowRadius: number;
	/** Deslocamento ao longo da normal, em texels da cascata (cresce com a largura de cada uma). */
	shadowNormalBiasTexels: number;
	/** Fim de cada cascata em metros a partir da câmera; o último valor é o `maxFar`. */
	cascadeSplits: readonly number[];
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

	/**
	 * Escala SI (ADR-0002). A direção segue o sol do `dawn_4k.hdr` (azimute ~45°), e os outros céus foram girados até
	 * ele; a elevação de 35° é artística.
	 */
	private readonly config: CSMConfig = {
		cascades: 4,
		cascadeSplits: [10, 26, 64, 200],
		maxFar: 200,
		mode: "custom",
		shadowMapSize: 2048,
		lightDirection: new THREE.Vector3(1, 1, 1).normalize(),
		shadowBias: -0.00005,
		shadowNormalBiasTexels: 1.5,
		shadowRadius: 2,
		lightMargin: 50,
		lightNear: 1,
		lightFar: 600,
	};

	/** @param sun cor e intensidade, consultadas a cada quadro */
	constructor(
		scene: THREE.Scene,
		camera: THREE.PerspectiveCamera,
		private readonly sun: Readonly<{ color: THREE.Color; intensity: number }>,
	) {
		super();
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
		const {
			cascades,
			maxFar,
			shadowMapSize,
			lightDirection,
			shadowBias,
			shadowRadius,
			mode,
			lightNear,
			lightFar,
			lightMargin,
		} = this.config;

		this.csm = new CSM({
			maxFar,
			cascades: cascades,
			mode,
			customSplitsCallback: (_cascades, _near, far, breaks) => {
				for (const split of this.config.cascadeSplits) breaks.push(Math.min(split / far, 1));
			},
			parent: this.scene,
			shadowMapSize,
			lightDirection: lightDirection?.clone().negate(),
			lightIntensity: this.sun.intensity,
			lightNear,
			lightFar,
			lightMargin,
			camera: this.camera,
		});
		this.csm.fade = true;

		this.csm.lights.forEach((light) => {
			light.shadow.bias = shadowBias ?? 0;
			light.shadow.radius = shadowRadius;
		});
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
			this.camera.updateMatrixWorld();
			// zoom e troca de câmera: tolerância de 2% para as cascatas não oscilarem durante a transição
			const fovChange = Math.abs(this.camera.fov / this.frustumFov - 1);
			const aspectChange = Math.abs(this.camera.aspect / this.frustumAspect - 1);
			if (fovChange > 0.02 || aspectChange > 0.02) this.updateFrustums();
			this.csm.update();
		}

		if (this.csmHelper && devMode.isEnabled()) {
			this.csmHelper.update();
		}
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

	/** Lado de cada mapa de sombra (px); o mapa é recriado no próximo quadro */
	setShadowMapSize(size: number): void {
		if (size === this.config.shadowMapSize || !this.csm) return;
		this.config.shadowMapSize = size;
		this.csm.shadowMapSize = size;
		for (const { shadow } of this.csm.lights) {
			shadow.mapSize.set(size, size);
			shadow.dispose();
			shadow.map = null;
		}
		this.updateFrustums();
	}

	/** Até onde há sombra (m); as duas cascatas de perto não mudam */
	setShadowDistance(distance: number): void {
		const { config, csm } = this;
		if (distance === config.maxFar || !csm) return;
		const [near, middle] = config.cascadeSplits;
		config.cascadeSplits = [near, middle, Math.round(4.525 * Math.sqrt(distance)), distance];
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
