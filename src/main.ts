import * as THREE from "three";

import "./styles/main.css";

import { CameraMode } from "./data/vehicles/types";
import VehicleAudio from "./audio/VehicleAudio";
import CameraController from "./components/CameraController";
import Environment from "./components/Environment";
import GameComponent from "./components/GameComponent";
import Player from "./components/Player";
import InputManager from "./input/InputManager";
import { devMode } from "./managers/DevModeManager";
import LightingManager from "./managers/LightingManager";
import PerformanceManager from "./managers/PerformanceManager";
import { PhysicsWorld } from "./physics/PhysicsWorld";
import RapierPhysicsWorld from "./physics/RapierPhysicsWorld";
import UIManager from "./managers/UIManager";
import AdaptiveResolution from "./render/AdaptiveResolution";
import LoadProgress from "./loaders/LoadProgress";
import { compiledFraction, compileMaterials, Priority, whenIdle } from "./render/gpuWarmup";
import { NIGHT_LAYER } from "./render/layers";
import { createDiscMaterial } from "./render/BrakeGlow";
import LightCar from "./render/LightCar";
import { createVehicleShaderSamples } from "./render/shaderVariants";
import { vehicleOcclusion } from "./render/vertexOcclusion";
import ModelWarmup from "./render/ModelWarmup";
import NightStage from "./render/NightStage";
import LoadingRing from "./ui/LoadingRing";
import PostProcessing, { readPostSettings } from "./render/PostProcessing";

/** Configuração do pipeline de cor. A exposição pode ser sobrescrita com `?exposure=<n>` na URL. */
const RENDER_CONFIG = {
	toneMapping: THREE.AgXToneMapping as THREE.ToneMapping,
	exposure: 1.3,
	maxPixelRatio: 2,
	cameraNear: 0.1,
	cameraFar: 1000,
};

/** Abertura: `?intro=garagem` põe a câmera de inspeção por cima da madrugada; o padrão já abre atrás do carro */
function readIntro(search: string): "amanhecer" | "garagem" {
	return new URLSearchParams(search).get("intro") === "garagem" ? "garagem" : "amanhecer";
}

function createVehicleSamples(): THREE.Group {
	const geometry = new THREE.PlaneGeometry();
	const materials = createVehicleShaderSamples();
	materials.push(createDiscMaterial(materials[materials.length - 1], geometry));
	return new THREE.Group().add(...materials.map((material) => new THREE.Mesh(geometry, material)));
}

function readExposure(): number {
	const value = Number(new URLSearchParams(window.location.search).get("exposure"));
	return Number.isFinite(value) && value > 0 ? value : RENDER_CONFIG.exposure;
}

/**
 * Classe principal do jogo
 */
class Game {
	public components: GameComponent[];
	public lastTime: number;

	public performanceManager!: PerformanceManager;
	public scene!: THREE.Scene;
	public physicsManager!: PhysicsWorld;
	public camera!: THREE.PerspectiveCamera;
	public renderer!: THREE.WebGLRenderer;
	public postProcessing: PostProcessing | null = null;
	/** null com `?adaptive=0` */
	private adaptiveResolution: AdaptiveResolution | null = null;
	/**
	 * O que `render` desenha. Cada etapa só começa com os shaders dela prontos: madrugada (abertura, já dirigível)
	 * e, depois de carregado, o cenário.
	 */
	private stage: "nada" | "madrugada" | "amanhecer" | "cenario" = "nada";
	private night: NightStage | null = null;
	private readonly progress = new LoadProgress(compiledFraction);
	private readonly loadingRing = new LoadingRing();
	private readonly exposure = readExposure();
	/** Uma malha por variante de shader dos veículos; fora da cena, mantém os programas vivos entre as trocas */
	private readonly vehicleSamples = createVehicleSamples();
	/** Preferência do sistema: sem onda, varredura, ponteiro de partida nem câmera de inspeção */
	private readonly reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
	/** Discos aquecendo na tomada da roda, e quanto (0–1) */
	private brakesOnShow = false;
	private showHeat = 0;

	public ui!: UIManager;
	public inputManager!: InputManager;
	public environment!: Environment;
	public lightingManager!: LightingManager;
	public player!: Player;
	public cameraController!: CameraController;
	public audio!: VehicleAudio;

	// binding do loop para manter o contexto 'this' correto no requestAnimationFrame
	private gameLoopBound: (now: number) => void;

	constructor() {
		this.components = [];
		this.lastTime = performance.now();
		this.gameLoopBound = this.gameLoop.bind(this);
	}

	/**
	 * Inicializa o jogo de forma assíncrona (aguarda o WASM do Rapier)
	 */
	async initialize(): Promise<void> {
		// gerenciador de desempenho
		this.performanceManager = new PerformanceManager();

		if (new URLSearchParams(window.location.search).get("ao") === "0") vehicleOcclusion.value = 0;

		// instanciando a cena
		this.scene = new THREE.Scene();

		// instanciando o gerenciador de física
		this.physicsManager = await RapierPhysicsWorld.create(this.scene);

		// instanciando a camera
		this.camera = new THREE.PerspectiveCamera(
			75,
			window.innerWidth / window.innerHeight,
			RENDER_CONFIG.cameraNear,
			RENDER_CONFIG.cameraFar,
		);

		// instanciando o renderizador e adicionando ao DOM; com pós-processamento o AA é feito na cadeia de passes
		const postSettings = readPostSettings(window.location.search);
		this.renderer = new THREE.WebGLRenderer({ antialias: !postSettings.enabled });
		// a conferência de erros espera cada shader; em produção eles já foram validados
		this.renderer.debug.checkShaderErrors = import.meta.env.DEV;
		this.renderer.shadowMap.enabled = true;
		this.renderer.shadowMap.type = THREE.PCFShadowMap;
		this.renderer.setClearColor(0x05070c, 1);
		this.renderer.outputColorSpace = THREE.SRGBColorSpace;
		this.renderer.toneMapping = RENDER_CONFIG.toneMapping;
		this.renderer.toneMappingExposure = this.exposure;

		this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, RENDER_CONFIG.maxPixelRatio));
		this.renderer.setSize(window.innerWidth, window.innerHeight, true);

		// linkando o renderizador ao container no HTML
		const container = document.getElementById("main");
		if (container) container.appendChild(this.renderer.domElement);

		// criando componentes do jogo
		this.ui = new UIManager();
		this.inputManager = new InputManager();
		this.environment = new Environment(this.scene, this.physicsManager, this.renderer);
		this.lightingManager = new LightingManager(this.scene, this.camera);
		if (postSettings.enabled) {
			this.postProcessing = new PostProcessing(this.renderer, this.scene, this.camera, postSettings.quality);
		}
		if (new URLSearchParams(window.location.search).get("adaptive") !== "0") {
			this.adaptiveResolution = new AdaptiveResolution();
		}
		const warmup = new ModelWarmup(
			this.renderer,
			this.scene,
			this.environment.ready,
			(object) => this.lightingManager.setupCSMMaterials(object),
			() => this.postProcessing?.sceneTarget ?? null,
		);
		const lightCar = new LightCar();
		this.night = new NightStage(this.scene);
		for (const box of this.environment.boxes) this.night.cover(box);
		const worldReady = this.prepareNight(lightCar).then(() => this.prepareWorld(warmup));
		const preparation = {
			// o carro completo só aparece no cenário definitivo; até lá, o de luz
			prepare: async (objects: THREE.Object3D[]) => {
				await worldReady;
				await warmup.prepare(objects);
				// na abertura, a varredura do carro entra depois de a onda passar por ele
				await this.night?.wavePastCar;
				performance.mark("carro-pronto");
			},
		};
		this.player = new Player(this.scene, this.inputManager.frame, this.physicsManager, preparation, lightCar);
		this.cameraController = new CameraController(
			this.camera,
			this.player,
			this.inputManager.look,
			this.physicsManager,
		);
		this.audio = new VehicleAudio(this.player, this.physicsManager);
		this.player.reducedMotion = this.reducedMotion;
		this.player.onVehicleReveal = () => this.onVehicleReveal();
		this.bindInputActions();
		this.ui.bindReplayControls(this.player);
		this.ui.mountRaceHud();

		// Configurar materiais existentes para usar CSM
		this.lightingManager.setupCSMMaterials();

		// Adicionar componentes à lista de componentes para update automático
		this.components = [
			this.player,
			// depois do jogador: usa a pose do veículo deste quadro
			this.environment,
			this.cameraController,
			// depois da câmera: as cascatas de sombra seguem a pose dela neste quadro
			this.lightingManager,
			this.performanceManager,
		];

		if (readIntro(window.location.search) === "garagem" && !this.reducedMotion) this.startInspection();

		// redimensionamento de tela
		window.addEventListener("resize", () => this.handleResize());

		// inicia o loop do jogo
		this.gameLoopBound(performance.now());
	}

	private async prepareNight(lightCar: LightCar): Promise<void> {
		const materials = [...this.night!.materials, ...lightCar.materials];
		await Promise.all([
			compileMaterials(this.renderer, materials, this.postProcessing?.sceneTarget ?? null, Priority.FIRST),
			this.postProcessing?.compileOutput(),
		]);
		this.camera.layers.set(NIGHT_LAYER);
		this.stage = "madrugada";
		performance.mark("madrugada-pronta");
	}

	private async prepareWorld(warmup: ModelWarmup): Promise<void> {
		// durante o download: nada aqui espera os arquivos
		const early = Promise.all([
			this.postProcessing?.compileEffects(),
			this.environment.compileLighting(),
			warmup.compile([this.scene]),
		]);
		// os dos veículos também, mas no fim da fila: o cenário não espera por eles
		void warmup.compile([this.vehicleSamples], Priority.BACKGROUND);
		const [asCompiled] = await Promise.all([this.environment.ready, early]);
		if (!asCompiled) await warmup.prepare([this.scene]);
		this.progress.complete();
		// o cenário entra por baixo da madrugada, que a onda vai recortando
		this.camera.layers.enable(0);
		this.stage = "amanhecer";
		this.night?.reveal(this.reducedMotion);
		performance.mark("cenario-pronto");
	}

	/** O veículo apareceu por inteiro: parado, o conta-giros faz a varredura da partida */
	private onVehicleReveal(): void {
		if (!this.reducedMotion && Math.abs(this.player.getTelemetry().forwardSpeed) < 1) this.ui.sweepGauges();
	}

	private selectVehicle(id: string): void {
		void this.player.changeVehicle(id);
		// as tomadas dependem das medidas do veículo
		if (this.cameraController.isInspecting) this.startInspection();
	}

	/** Passeio pelos detalhes do carro; qualquer comando de direção, clique ou C devolve a câmera do jogo */
	private startInspection(): void {
		this.cameraController.startInspection((shot) => (this.brakesOnShow = shot === "roda"));
		this.ui.setHint("Acelere para assumir o volante");
	}

	private updateInspection(deltaTime: number): void {
		this.renderer.toneMappingExposure = this.exposure * this.cameraController.fade;
		if (!this.cameraController.isInspecting) return;
		if (this.brakesOnShow) {
			this.showHeat = Math.min(1, this.showHeat + deltaTime / 3);
			this.player.warmBrakes(this.showHeat);
		} else this.showHeat = 0;
		const { throttle, brake, steer, handbrake } = this.inputManager.frame;
		if (throttle + brake + Math.abs(steer) > 0.05 || handbrake || this.inputManager.look.pointerLocked) {
			this.cameraController.stopInspection();
			this.ui.setHint(null);
		}
	}

	/** Ações discretas do input tratadas por quem é dono de cada uma */
	private bindInputActions(): void {
		const input = this.inputManager;
		input.on("toggleDevMode", () => devMode.toggle());
		input.on("cycleCamera", () => this.cameraController.cycleCameraMode());
		input.on("resetCamera", () => this.cameraController.resetCamera());
		input.on("selectVehicle1", () => this.selectVehicle("bmw_f82"));
		input.on("selectVehicle2", () => this.selectVehicle("mercedes_g63"));
		input.on("resetVehicle", () => this.player.resetCar());
		input.on("toggleAudio", () => this.audio.toggleMute());
	}

	handleResize(): void {
		const width = window.innerWidth;
		const height = window.innerHeight;

		this.camera.aspect = width / height;
		this.camera.updateProjectionMatrix();

		this.applyPixelRatio();
		this.renderer.setSize(width, height, true);
	}

	private applyPixelRatio(): void {
		const native = Math.min(window.devicePixelRatio, RENDER_CONFIG.maxPixelRatio);
		this.renderer.setPixelRatio(native * (this.adaptiveResolution?.scale ?? 1));
	}

	gameLoop(now: number): void {
		requestAnimationFrame(this.gameLoopBound);

		// deltaTime real (segundos)
		let deltaTime = (now - this.lastTime) / 1000;
		this.lastTime = now;

		if (this.adaptiveResolution?.update(deltaTime)) this.applyPixelRatio();

		// limitar deltaTime para evitar saltos grandes
		if (deltaTime > 0.1) {
			deltaTime = 0.1;
		}

		// ler dispositivos de entrada antes de qualquer consumidor
		this.inputManager.update();

		// atualizar fisica
		this.physicsManager.update(deltaTime);

		// atualizar lógica do Jogo (componentes)
		this.update(deltaTime);

		this.audio.setInterior(this.cameraController.mode === CameraMode.FIRST_PERSON);
		this.audio.update(deltaTime);

		// atualizar UI
		this.ui.updatePlayerInfo(deltaTime, this.player);

		// renderizar cena (Three.js)
		this.render();
	}

	update(deltaTime: number): void {
		// atualizar todos os componentes registrados
		this.components.forEach((component) => {
			if (component.update) {
				component.update(deltaTime);
			}
		});
		this.progress.update(deltaTime);
		this.loadingRing.update(this.progress.value);
		this.updateNight(deltaTime);
		this.updateInspection(deltaTime);
	}

	private updateNight(deltaTime: number): void {
		if (!this.night) return;
		const halfLength = this.player.getDefinition().physics.size.x / 2;
		this.night.update(deltaTime, this.progress.value, this.player.chassisPose, halfLength);
		if (!this.night.finished) return;
		this.camera.layers.set(0);
		this.stage = "cenario";
		const night = this.night;
		this.night = null;
		night.hide();
		void whenIdle(() => night.dispose());
	}

	render(): void {
		if (this.stage === "nada") this.renderer.clear();
		else if (this.postProcessing) this.postProcessing.render();
		else this.renderer.render(this.scene, this.camera);
	}
}

// Iniciar o jogo
async function initGame(): Promise<void> {
	try {
		const game = new Game();
		await game.initialize();
	} catch (error) {
		console.error("Erro ao inicializar: ", error);
	}
}

void initGame();
