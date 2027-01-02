import * as THREE from "three";

import "./styles/main.css";

import GarageVisit from "./app/GarageVisit";
import MobilePlatform, { isHandheld } from "./app/MobilePlatform";
import { createRest } from "./app/restBetweenSlices";
import VehicleAudio from "./audio/VehicleAudio";
import CameraController from "./components/CameraController";
import Environment, { Place, SceneryDetail } from "./components/Environment";
import { getVehicleDefinition, VEHICLE_DEFINITIONS, VehicleDefinition } from "./data/vehicles";
import garageRoom from "./data/world/garage.json";
import { GARAGE, MAX_ROAD_SEED, PlaceId, TRACK_IDS } from "./data/world/tracks";
import GameComponent from "./components/GameComponent";
import MotionLayer from "./components/MotionLayer";
import Player from "./components/Player";
import ScoreKeeper from "./components/ScoreKeeper";
import TrafficLayer from "./components/TrafficLayer";
import GarageOpening from "./opening/GarageOpening";
import DrivingFeel, { DrivingSignals, Feel } from "./haptics/drivingFeel";
import Rumble from "./haptics/Rumble";
import type { DeviceState } from "./input/DeviceStore";
import InputManager from "./input/InputManager";
import { padName } from "./input/padLayout";
import { devMode } from "./managers/DevModeManager";
import LightingManager from "./managers/LightingManager";
import PerformanceManager from "./managers/PerformanceManager";
import VehicleManager from "./managers/VehicleManager";
import { PhysicsWorld } from "./physics/PhysicsWorld";
import RapierPhysicsWorld from "./physics/RapierPhysicsWorld";
import UIManager from "./managers/UIManager";
import type MenuStore from "./ui/menu/MenuStore";
import { HUD_MODE_NAMES, TRANSMISSION_NAMES } from "./ui/format";
import { turnPage } from "./ui/telemetry/pages";
import { describeAssists } from "./ui/telltales";
import { TRANSMISSION_MODES } from "./vehicle/GearSelector";
import { AssistSettings, NEXT_STABILITY } from "./vehicle/assists/DriverAssists";
import AdaptiveResolution from "./render/AdaptiveResolution";
import LoadProgress from "./loaders/LoadProgress";
import { compiledFraction, compileMaterials, Priority } from "./render/gpuWarmup";
import { SCRAPE_EFFICIENCY } from "./vehicle/brakeScrape";
import { performStunt } from "./vehicle/stunts";
import { createDiscMaterial } from "./render/BrakeGlow";
import DawnTransition from "./render/DawnTransition";
import ParkedCars from "./render/garage/ParkedCars";
import LightCar from "./render/LightCar";
import { createVehicleShaderSamples } from "./render/shaderVariants";
import { vehicleOcclusion } from "./render/vertexOcclusion";
import ModelWarmup from "./render/ModelWarmup";
import NightStage from "./render/NightStage";
import LoadingRing from "./ui/LoadingRing";
import { applyColorLook } from "./render/colorLook";
import SceneMotion from "./render/motion/SceneMotion";
import PostProcessing, { PostOptions, readPostSettings } from "./render/PostProcessing";
import {
	GRAPHICS_PRESETS,
	GraphicsDetail,
	SHADOW_DISTANCES,
	REFLECTIONS,
	SHADOW_LEVELS,
	TEXTURE_FILTERS,
	TEXTURE_LEVELS,
	VEGETATION_LEVELS,
} from "./render/graphicsOptions";
import { canDrive, drivableCar, ownsCar } from "./game/economy/dealership";
import FiguresCache from "./game/garage/FiguresCache";
import { classOf, performanceIndex } from "./game/garage/performance";
import { buildVehicle } from "./game/garage/buildVehicle";
import {
	buildOf,
	CarProgress,
	carOf,
	classPrize,
	EMPTY_PROGRESS,
	finishRun,
	runsOfClass,
} from "./game/progress/progress";
import { creditsFor, RUN_MODE_IDS } from "./game/scoring/rules";
import type { RunResult } from "./game/scoring/ScoreRun";
import { summarize } from "./ui/score/scoreView";
import { claimWriter } from "./persistence/claimWriter";
import IndexedDbStorage from "./persistence/IndexedDbStorage";
import ProgressStore from "./persistence/ProgressStore";
import SettingsStore from "./settings/SettingsStore";
import { resolveKeys } from "./settings/keys";
import { resolveButtons } from "./settings/padButtons";
import { DEFAULT_SETTINGS, GameSettings, HANDHELD_SETTINGS, HUD_MODES } from "./settings/settings";
import { ROW_STEP } from "./world/road/RoadPath";
import { createRoadPose, locateOnRoad, placeOnRoad } from "./world/road/roadPlace";
import type { StructureKind } from "./world/structures/Structures";
import { createSurfaceSample } from "./world/SurfaceProbe";

applyColorLook();

/** Configuração do pipeline de cor. A exposição pode ser sobrescrita com `?exposure=<n>` na URL. */
const RENDER_CONFIG = {
	toneMapping: THREE.AgXToneMapping as THREE.ToneMapping,
	exposure: 1.3,
	cameraNear: 0.1,
	cameraFar: 1000,
};

/** Tempo só em linhas de luz, na troca de carro ou de pista (ms) */
const NIGHT_TIME = 700;

/** Pixels desenhados por ponto da tela, no máximo */
const MAX_PIXEL_RATIO = 2;
/** O mesmo sem a opção de alta densidade; a tela do celular fica perto do olho, mas a placa de vídeo dele é fraca */
const HANDHELD_PIXEL_RATIO = 1.5;
/** Folga do limite de quadros (ms): os quadros do navegador não chegam em intervalos exatos */
const FRAME_LIMIT_SLACK = 2;
/** Rolagem da tela com o analógico direito (px por rad/s da câmera) */
const SCROLL_SPEED = 420;
/** Vibração de exemplo, ao mudar a força dela */
const TEST_FEEL: Feel = { strong: 0.8, weak: 0.6, left: 0, right: 0 };

function sceneryDetail({ textures, filter, vegetation, reflections }: GraphicsDetail): SceneryDetail {
	return {
		textures: { maxSize: TEXTURE_LEVELS[textures].size, anisotropy: TEXTURE_FILTERS[filter].samples },
		vegetation: VEGETATION_LEVELS[vegetation],
		reflections: REFLECTIONS[reflections].scale,
	};
}

/** Itens cuja troca refaz a cadeia de imagem */
const POST_OPTIONS: readonly (keyof PostOptions)[] = ["antialiasing", "bloom", "motionBlur"];

/** O carro espera o progresso salvo no máximo isto (ms) */
const PROGRESS_WAIT = 400;

/** O atalho para pontes e túneis para o carro a esta distância deles e do eixo da via (m); pedido de novo ali mesmo, a folga (linhas) leva ao seguinte */
const VISIT = { before: 150, lane: 1.9, slack: 8 };
/** Centro do muro de testes a partir do carro (m) */
const BARRIER_OFFSET = { ahead: 25, right: 3.5 };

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
	/** Os shaders da madrugada, a primeira imagem, estão prontos: antes disso, desenhar travaria */
	private canRender = false;
	private dawn!: DawnTransition;
	private opening!: GarageOpening;
	private garage!: GarageVisit;
	private readonly progress = new LoadProgress(compiledFraction);
	private readonly loadingRing = new LoadingRing();
	private readonly exposure = readExposure();
	/** Uma malha por variante de shader dos veículos; fora da cena, mantém os programas vivos entre as trocas */
	private readonly vehicleSamples = createVehicleSamples();
	/** Preferência do sistema: sem passeio de câmera, onda, varredura nem ponteiro de partida */
	private readonly reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

	private readonly handheld = isHandheld();
	private readonly mobile = new MobilePlatform();
	private readonly settings = SettingsStore.forBrowser(this.handheld ? HANDHELD_SETTINGS : DEFAULT_SETTINGS);
	private readonly url = new URLSearchParams(window.location.search);
	/** Itens gráficos em uso; os da URL valem até o jogador escolher outros */
	private graphics: GraphicsDetail = this.settings.getState().graphics.detail;
	/** Resolve quando a última mudança de gráficos está na imagem */
	private graphicsReady: Promise<void> = Promise.resolve();
	private readonly progressStore = new ProgressStore(new IndexedDbStorage(), claimWriter);
	private readonly figures = new FiguresCache(
		() => RapierPhysicsWorld.create(null),
		createRest(() => this.paused),
	);
	/** Índice do carro na pista com as peças dele; null se a medição falhar */
	private carIndex: Promise<number | null> = Promise.resolve(null);
	/** O mesmo, depois de medido */
	private measuredIndex: number | null = null;
	private worldReady: Promise<void> = Promise.resolve();
	/** Ferramentas de desenvolvimento no menu (`?dev`) */
	private readonly developer = this.url.has("dev");
	private paused = false;
	/** Quando o próximo quadro pode sair, com limite de quadros (ms) */
	private nextFrame = 0;
	/** Com o jogo pausado, só redesenha quando algo muda */
	private needsRedraw = false;
	private relockPointer = false;
	private readonly vehiclePosition = { x: 0, y: 0, z: 0 };
	/** Amanhecer da última troca de carro; o modelo completo espera por ele */
	private vehicleDawn: Promise<void> = Promise.resolve();
	private menuStore: MenuStore | null = null;
	/** Onde o jogador está; nas configurações fica o destino, que a garagem não muda */
	private location: PlaceId = GARAGE;
	/** Carros do jogador montados, por id, até as peças deles mudarem */
	private readonly builtCars = new Map<string, { car: CarProgress; definition: VehicleDefinition }>();

	public ui!: UIManager;
	public inputManager!: InputManager;
	public environment!: Environment;
	public lightingManager!: LightingManager;
	private trafficLayer!: TrafficLayer;
	private scoreKeeper!: ScoreKeeper;
	private motionLayer!: MotionLayer;
	/** O que se mexeu no quadro, para o desfoque de movimento */
	private readonly motion = new SceneMotion();
	public player!: Player;
	public cameraController!: CameraController;
	public audio!: VehicleAudio;

	private readonly rumble = new Rumble();
	private readonly drivingFeel = new DrivingFeel();
	private readonly rumbleSignals = { absActive: false } as DrivingSignals;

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
		if (this.url.get("ao") === "0") vehicleOcclusion.value = 0;
		devMode.setEnabled(this.developer && this.settings.getState().tests.debugLines);

		// instanciando a cena
		this.scene = new THREE.Scene();

		// instanciando o gerenciador de física
		const [physicsManager] = await Promise.all([
			RapierPhysicsWorld.create(this.scene),
			// o primeiro carro já nasce com as peças dele; um armazenamento lento não segura a abertura
			Promise.race([this.progressStore.settled(), new Promise((resolve) => setTimeout(resolve, PROGRESS_WAIT))]),
		]);
		this.physicsManager = physicsManager;

		// instanciando a camera
		this.camera = new THREE.PerspectiveCamera(
			75,
			window.innerWidth / window.innerHeight,
			RENDER_CONFIG.cameraNear,
			RENDER_CONFIG.cameraFar,
		);

		// instanciando o renderizador e adicionando ao DOM; com pós-processamento o AA é feito na cadeia de passes
		const postSettings = readPostSettings(window.location.search);
		if (postSettings.quality) this.graphics = GRAPHICS_PRESETS[postSettings.quality];
		this.renderer = new THREE.WebGLRenderer({ antialias: !postSettings.enabled });
		// a conferência de erros espera cada shader; em produção eles já foram validados
		this.renderer.debug.checkShaderErrors = import.meta.env.DEV;
		this.renderer.shadowMap.enabled = true;
		this.renderer.shadowMap.type = THREE.PCFShadowMap;
		this.renderer.setClearColor(0x05070c, 1);
		this.renderer.outputColorSpace = THREE.SRGBColorSpace;
		this.renderer.toneMapping = RENDER_CONFIG.toneMapping;
		this.renderer.toneMappingExposure = this.exposure;

		this.applyPixelRatio();
		this.renderer.setSize(window.innerWidth, window.innerHeight, true);
		this.performanceManager = new PerformanceManager(this.renderer, () => ({
			vehicle: this.player.vehicleId,
			quality: this.settings.getState().graphics.quality,
			graphics: this.graphics,
			resolutionScale: this.adaptiveResolution?.scale ?? 1,
			track: this.location,
		}));

		// o sistema tomou a placa de vídeo, o que no celular acontece por falta de memória: só recarregando a imagem volta
		this.renderer.domElement.addEventListener("webglcontextlost", () => {
			this.progressStore.save();
			this.leaveWheel();
			document.querySelector<HTMLDialogElement>("#image-lost")?.showModal();
		});

		// linkando o renderizador ao container no HTML
		const container = document.getElementById("main");
		if (container) container.appendChild(this.renderer.domElement);

		// criando componentes do jogo
		this.ui = new UIManager(this.performanceManager.read);
		this.inputManager = new InputManager(undefined, this.handheld ? "touch" : "keys");
		const night = new NightStage(this.scene);
		this.environment = new Environment(
			this.scene,
			this.physicsManager,
			{
				renderer: this.renderer,
				detail: sceneryDetail(this.graphics),
				prepare: (object) => warmup.compile([object]),
			},
			night,
			this.place,
		);
		this.lightingManager = new LightingManager(this.scene, this.camera, this.environment.sun);
		if (postSettings.enabled) {
			this.postProcessing = new PostProcessing(
				this.renderer,
				this.scene,
				this.camera,
				this.graphics,
				this.motion,
				this.lightingManager.sunShadows,
			);
		}
		this.applyShadows();
		const warmup = new ModelWarmup(
			this.renderer,
			this.scene,
			this.environment.ready,
			(object) => this.lightingManager.setupCSMMaterials(object),
			() => this.postProcessing?.sceneTarget ?? null,
		);
		const lightCar = new LightCar();
		this.dawn = new DawnTransition(night, this.camera);
		this.dawn.cover(() => this.progress.value);

		const firstImage = this.prepareFirstImage([...night.materials, ...lightCar.materials]);
		const worldReady = firstImage.then(() => this.prepareWorld(warmup));
		this.worldReady = worldReady;
		let carReady!: () => void;
		const firstCar = new Promise<void>((resolve) => (carReady = resolve));
		const preparation = {
			prepare: async (objects: THREE.Object3D[]) => {
				await worldReady;
				await warmup.prepare(objects);
				carReady();
				const entrance = await this.opening.modelEntrance();
				await this.vehicleDawn;
				performance.mark("carro-pronto");
				return entrance;
			},
		};
		const vehicleManager = new VehicleManager();
		this.player = new Player(
			this.scene,
			this.inputManager.frame,
			this.physicsManager,
			this.environment.surface,
			preparation,
			lightCar,
			drivableCar(this.progressStore.getState().progress, this.settings.getState().game.vehicleId),
			(id) => buildOf(carOf(this.progressStore.getState().progress, id)),
			vehicleManager,
		);
		this.trafficLayer = new TrafficLayer(
			this.scene,
			this.physicsManager,
			this.camera,
			() => this.player.physics.chassisBody,
		);
		this.scoreKeeper = new ScoreKeeper(this.physicsManager, this.player, this.trafficLayer);
		this.scoreKeeper.onEnd = (result) => void this.onRunEnd(result);
		this.scoreKeeper.onCruisePay = (credits) => void this.onCruisePay(credits);
		this.cameraController = new CameraController(
			this.camera,
			this.player,
			this.inputManager.look,
			this.environment.surface,
			this.physicsManager,
		);
		this.cameraController.reducedMotion = this.reducedMotion;
		this.motionLayer = new MotionLayer(
			this.motion,
			this.camera,
			this.player,
			this.trafficLayer,
			this.environment.sun,
		);
		this.motionLayer.enabled = this.graphics.motionBlur !== "off";
		this.opening = new GarageOpening(this.cameraController, this.player, this.dawn);
		const parked = new ParkedCars(
			this.scene,
			this.physicsManager,
			vehicleManager,
			firstCar,
			(objects) => warmup.prepare(objects),
			garageRoom.bays,
		);
		this.garage = this.createGarage(parked);
		this.audio = new VehicleAudio(this.player, this.physicsManager, this.camera);
		this.audio.prepare();
		this.player.reducedMotion = this.reducedMotion;
		this.player.onVehicleReveal = () => this.onVehicleReveal();
		this.ui.mountRaceHud({ device: this.inputManager.device, settings: this.settings }, this.inputManager);
		void firstCar.then(() => this.measureCar(this.player.vehicleId));
		this.progressStore.subscribe(() => {
			this.showBestRuns();
			// o progresso chegou depois do carro; com o menu aberto, carro e peças entram na volta
			if (!this.paused) this.syncGarage();
		});
		this.mountMenu();
		this.garage.enter(this.reducedMotion ? "choosing" : "details");
		this.applySettings(this.settings.getState());
		this.settings.subscribe((now, before) => this.applySettings(now, before));
		this.bindInputActions();

		// Configurar materiais existentes para usar CSM
		this.lightingManager.setupCSMMaterials();

		// Adicionar componentes à lista de componentes para update automático
		this.components = [
			this.player,
			// depois do jogador: usa a pose do veículo deste quadro
			this.environment,
			this.trafficLayer,
			// depois do trânsito: usa os choques deste quadro
			this.scoreKeeper,
			this.cameraController,
			// depois da câmera: as cascatas de sombra seguem a pose dela neste quadro
			this.lightingManager,
			this.motionLayer,
		];

		// antes da primeira imagem, o tempo da primeira tomada correria sem ninguém ver
		void firstImage.then(() => this.garage.startOpening());
		this.opening.showWorld(worldReady, firstCar);

		// redimensionamento de tela
		window.addEventListener("resize", () => this.handleResize());
		// último aviso confiável antes de a página fechar
		document.addEventListener("visibilitychange", () => {
			if (!document.hidden) return;
			this.progressStore.save();
			// no celular, trocar de aplicativo nem sempre tira o foco da janela
			this.leaveWheel();
		});
		// na escolha do carro não há o que pausar
		window.addEventListener("blur", () => this.leaveWheel());
		this.mobile.onUpright = () => this.leaveWheel();
		// largou o controle e passou à tela já dirigindo: o sensor só liga ao levantar o dedo
		window.addEventListener("pointerup", () => {
			const { scheme } = this.settings.getState().touch;
			if (this.isTouching && this.isDriving && scheme === "inclinar") this.startTilt();
		});

		// inicia o loop do jogo
		this.gameLoopBound(performance.now());
	}

	private async prepareFirstImage(materials: THREE.Material[]): Promise<void> {
		await Promise.all([
			compileMaterials(this.renderer, materials, this.postProcessing?.sceneTarget ?? null, Priority.FIRST),
			this.postProcessing?.compileOutput(),
		]);
		this.canRender = this.needsRedraw = true;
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
		void warmup.compile(
			[this.vehicleSamples, this.environment.groundSamples, this.trafficLayer.samples],
			Priority.BACKGROUND,
		);
		const [asCompiled] = await Promise.all([this.environment.ready, early, this.environment.trackReady]);
		if (!asCompiled) await warmup.prepare([this.scene]);
		this.progress.complete();
		performance.mark("cenario-pronto");
	}

	/** Leva aos sistemas o que mudou nas escolhas do jogador; sem `before`, leva tudo */
	private applySettings(now: GameSettings, before?: GameSettings): void {
		if (now.units !== before?.units) this.ui.setUnits(now.units);
		this.ui.hudMode = now.hud.mode;
		if (now.telemetry !== before?.telemetry) {
			const page = now.telemetry.open ? now.telemetry.page : null;
			this.ui.setTelemetryPage(page);
			this.performanceManager.setEnabled(page === "desempenho");
		}
		devMode.setEnabled(this.developer && now.tests.debugLines);
		if (now.game.traffic !== before?.game.traffic) this.rebuildTraffic();
		if (now.game.scoring !== before?.game.scoring) this.applyScoring(now.game.scoring);
		if (now.camera !== before?.camera) {
			this.cameraController.sensitivity = now.camera.sensitivity;
			this.cameraController.invertY = now.camera.invertY;
			this.cameraController.dynamicFov = now.camera.dynamicFov && !this.reducedMotion;
			this.cameraController.shake = this.reducedMotion ? 0 : now.camera.shake;
			this.cameraController.stableHorizon = now.camera.stableHorizon;
			// na abertura, a câmera escolhida só entra quando o carro completo aparecer
			if (before) this.cameraController.setMode(now.camera.mode);
		}
		this.player.counterSteer = now.counterSteer;
		this.player.steeringSpeed = now.steering.speed;
		this.inputManager.steerDeadzone = now.steering.deadzone;
		this.inputManager.steerCurve = now.steering.stickCurve;
		if (now.audio !== before?.audio) {
			this.audio.setMuted(now.audio.muted);
			this.audio.setVolumes(now.audio);
		}
		if (now.graphics !== before?.graphics) {
			const { adaptiveResolution, detail, brightness } = now.graphics;
			this.renderer.toneMappingExposure = this.exposure * brightness;
			if (adaptiveResolution !== before?.graphics.adaptiveResolution) {
				const allowed = before !== undefined || this.url.get("adaptive") !== "0";
				this.adaptiveResolution = adaptiveResolution && allowed ? new AdaptiveResolution() : null;
			}
			if (before && detail !== before.graphics.detail) this.graphicsReady = this.changeGraphics(detail);
			this.applyPixelRatio();
		}
		if (now.touch !== before?.touch) this.applyTouch(now.touch, before !== undefined);
		if (now.keys !== before?.keys) this.inputManager.setKeys(resolveKeys(now.keys));
		if (now.pad !== before?.pad) {
			this.inputManager.setPadButtons(resolveButtons(now.pad.buttons));
			this.inputManager.setPadLayouts(now.pad.layouts);
			this.rumble.strength = now.pad.rumble;
		}
		for (const [id, vehicle] of Object.entries(now.vehicles)) {
			if (vehicle !== before?.vehicles[id]) this.player.setSettings(id, vehicle);
		}
		this.needsRedraw = true;
	}

	/** @param chosen o jogador acabou de escolher: só num toque dele o navegador libera o sensor */
	private applyTouch(chosenTouch: GameSettings["touch"], chosen: boolean): void {
		const { touch, tilt } = this.inputManager;
		const { scheme, autoThrottle, size, sensitivity, fullscreen } = chosenTouch;
		touch.reset();
		Object.assign(touch, { scheme, autoThrottle, size, sensitivity });
		tilt.sensitivity = sensitivity;
		this.mobile.fullscreen = fullscreen;
		if (scheme !== "inclinar") tilt.stop();
		else if (chosen) this.startTilt();
	}

	private startTilt(): void {
		void this.inputManager.tilt.start(() => {
			this.settings.set("touch", { scheme: "arrastar" });
			this.ui.notify("Sem acesso ao sensor: direção por deslize");
		});
	}

	/** O jogador vai dirigir, e isto roda dentro do toque dele */
	private takeWheel(): void {
		if (!this.isTouching) return;
		void this.mobile.enter();
		if (this.settings.getState().touch.scheme === "inclinar") this.startTilt();
	}

	private get isTouching(): boolean {
		return this.inputManager.device.getState().device === "touch";
	}

	/** O jogador não está mais olhando: pausa, a não ser na escolha do carro, onde não há o que pausar */
	private leaveWheel(): void {
		if (!this.garage.choosing) this.setPaused(true);
	}

	/** Aplica os itens gráficos sem travar: os passes de imagem novos só entram depois de compilados */
	private async changeGraphics(graphics: GraphicsDetail): Promise<void> {
		this.graphics = graphics;
		await this.worldReady;
		if (graphics !== this.graphics) return;
		const { options } = this.postProcessing ?? {};
		if (options && POST_OPTIONS.some((key) => options[key] !== graphics[key])) {
			const { sunShadows } = this.lightingManager;
			const next = new PostProcessing(this.renderer, this.scene, this.camera, graphics, this.motion, sunShadows);
			await next.compileOutput();
			await next.compileEffects();
			if (graphics !== this.graphics) {
				next.dispose();
				return;
			}
			this.postProcessing!.dispose();
			this.postProcessing = next;
		}
		this.applyShadows();
		this.motionLayer.enabled = graphics.motionBlur !== "off";
		await this.environment.setDetail(sceneryDetail(graphics));
		this.needsRedraw = true;
	}

	private applyShadows(): void {
		this.lightingManager.setShadowDistance(SHADOW_DISTANCES[this.graphics.shadowDistance].meters);
		this.lightingManager.setShadowMapSize(SHADOW_LEVELS[this.graphics.shadows].size);
	}

	/** Tempo da placa de vídeo para desenhar a imagem atual, com o menu aberto */
	private async measureImage() {
		await this.graphicsReady;
		return this.performanceManager.measureImage(() => this.redrawPaused());
	}

	private resetCar(): void {
		if (this.garage.active) {
			this.garage.enter();
			return;
		}
		this.player.resetCar();
		this.trafficLayer.traffic?.clearAround();
		this.scoreKeeper.run.breakCombo();
		this.cameraController.snap();
	}

	private mountMenu(): void {
		const menu = this.ui.mountMenu(
			this.settings,
			this.progressStore,
			{
				resume: () => {
					this.setPaused(false);
				},
				resetVehicle: () => {
					this.resetCar();
					this.setPaused(false);
				},
				selectVehicle: (id) => {
					this.selectVehicle(id);
					this.setPaused(false);
				},
				selectLandscape: (landscape) => {
					this.setPaused(false);
					this.changeRoad({ landscape });
				},
				selectTrack: (trackId) => {
					this.setPaused(false);
					void this.goTo({ trackId });
				},
				goToGarage: () => {
					this.setPaused(false);
					void this.goTo({ trackId: GARAGE });
				},
				tuneCar: (id) => {
					this.setPaused(false);
					void this.tuneCar(id);
				},
				newRoad: () => {
					this.setPaused(false);
					this.changeRoad({ roadSeed: 1 + Math.floor(Math.random() * MAX_ROAD_SEED) });
				},
				trade: (change) => this.progressStore.commit(`compra:${Date.now()}`, change),
				measure: (vehicleId, build) => this.figures.get(vehicleId, getVehicleDefinition(vehicleId)!, build),
				heatBrakes: () => {
					this.setPaused(false);
					// um pouco além de onde o metal raspa: até chegar à freada, o disco esfria
					this.player.physics.heatBrakes(SCRAPE_EFFICIENCY - 0.05);
					this.ui.notify("Freios superaquecidos: acelere e freie forte");
				},
				placeBarrier: () => {
					this.setPaused(false);
					this.placeBarrier();
				},
				stunt: (kind) => {
					this.setPaused(false);
					if (this.location === GARAGE) this.ui.notify("Saia da garagem para testar");
					else performStunt(this.player.physics, kind);
				},
				visit: (kind) => {
					this.setPaused(false);
					void this.visit(kind);
				},
				installation: () => this.mobile.installation,
				install: () => this.mobile.install(),
				testRumble: () =>
					this.rumble.update(this.inputManager.pad?.source ?? null, TEST_FEEL, performance.now()),
				measureImage: () => this.measureImage(),
				developer: this.developer,
				exportPerformance: () => this.performanceManager.download(),
			},
			{
				store: this.garage.store,
				look: this.garage.look,
				drive: () => {
					this.takeWheel();
					this.garage.drive();
				},
				tune: this.garage.tune,
				choose: this.garage.choose,
				show: this.garage.show,
				turnDestination: (step) => this.turnDestination(step),
			},
			this.player.vehicleId,
			this.inputManager,
		);
		this.menuStore = menu?.store ?? null;
	}

	private createGarage(parked: ParkedCars): GarageVisit {
		return new GarageVisit(
			this.player,
			this.cameraController,
			this.opening,
			parked,
			() => this.environment.garage,
			{
				cars: () => {
					const { garage } = this.progressStore.getState().progress;
					const owned = garage.filter((id) => id in VEHICLE_DEFINITIONS);
					// antes de escolher o primeiro carro, todos estão à mão
					return owned.length > 0 ? owned : Object.keys(VEHICLE_DEFINITIONS);
				},
				definition: (id) => this.builtCar(id),
				owns: (id) => ownsCar(this.progressStore.getState().progress, id),
				isNight: () => this.dawn.active,
				takeCar: (id) => this.useCar(id),
				onPhaseChange: () => {
					this.inputManager.awaitRelease();
					this.showScreen();
				},
				onStart: () => this.onDeparture(),
				onLeave: () => void this.goTo({}),
				turnDestination: (step) => this.turnDestination(step),
				openShop: (viewedId) => {
					this.menuStore?.set({ tab: "Garagem", viewedId });
					this.setPaused(true);
				},
			},
		);
	}

	private builtCar(vehicleId: string): VehicleDefinition {
		const car = carOf(this.progressStore.getState().progress, vehicleId);
		let built = this.builtCars.get(vehicleId);
		if (built?.car !== car) {
			built = { car, definition: buildVehicle(getVehicleDefinition(vehicleId)!, buildOf(car)) };
			this.builtCars.set(vehicleId, built);
		}
		return built.definition;
	}

	/** Lugar em que o jogador está, com as escolhas da estrada */
	private get place(): Place {
		return { ...this.settings.getState().game, trackId: this.location };
	}

	private turnDestination(step: number): void {
		const index = TRACK_IDS.indexOf(this.settings.getState().game.trackId) + step;
		this.settings.set("game", { trackId: TRACK_IDS[(index + TRACK_IDS.length) % TRACK_IDS.length] });
	}

	/** Outra paisagem ou outra estrada: na garagem, fica para a saída */
	private changeRoad(change: Partial<Pick<Place, "landscape" | "roadSeed">>): void {
		if (this.location === GARAGE) this.settings.set("game", change);
		else void this.goTo(change);
	}

	/** O jogador confirmou o carro: o motor pega, e a câmera escolhida entra */
	private onDeparture(): void {
		this.cameraController.setMode(this.settings.getState().camera.mode);
		if (!this.reducedMotion) this.ui.sweepGauges();
		// enquanto o portão abre; até aqui, nada do lado de fora foi baixado
		void this.environment.prepareOutside();
	}

	/** Dá a tela, o som e os comandos a quem está na frente: o menu, a garagem ou o carro */
	private showScreen(): void {
		const { paused, garage, inputManager } = this;
		this.ui.show(paused ? "menu" : garage.choosing ? "garage" : "hud");
		inputManager.onMenuCommand = (paused ? this.menuStore?.command : garage.command) ?? null;
		inputManager.menuOpen = paused || garage.choosing;
		this.audio.setPaused(paused || garage.choosing);
		if (this.handheld) this.mobile.stayAwake(this.isDriving);
	}

	private get isDriving(): boolean {
		return !this.paused && !this.garage.choosing;
	}

	/** Muro de testes à direita do carro, paralelo a ele, para ouvir batidas e raspagens */
	private placeBarrier(): void {
		const { chassisBody } = this.player.physics;
		const heading = chassisBody.getRotation(new THREE.Quaternion());
		// só a direção: num carro inclinado o muro continua em pé
		heading.set(0, heading.y, 0, heading.w).normalize();
		const position = new THREE.Vector3(BARRIER_OFFSET.ahead, 0, BARRIER_OFFSET.right).applyQuaternion(heading);
		position.add(chassisBody.getPosition(new THREE.Vector3()));
		const ground = createSurfaceSample();
		// dentro de um túnel, o piso mais alto é o morro
		if (this.environment.surface.sample(position.x, position.z, position.y + 1, ground)) position.y = ground.height;
		this.lightingManager.setupCSMMaterials(this.environment.placeBarrier(position, heading));
		this.ui.notify("Muro à direita: encoste, raspe ou bata nele");
	}

	/** Pausa física, som, animações e desenho; a volta não dá salto porque o tempo parado não conta */
	private setPaused(paused: boolean): void {
		if (paused === this.paused) return;
		if (paused) this.relockPointer = this.inputManager.isPointerLocked;
		this.paused = paused;
		if (!paused) this.takeWheel();
		this.rumble.stop();
		this.showScreen();
		if (paused) this.progressStore.save();
		else this.syncGarage();
		if (!paused && this.relockPointer && !this.garage.choosing) this.inputManager.lockPointer();
	}

	/** Segue as compras e vendas: troca um carro que não é mais do jogador e instala as peças, o que encerra a corrida */
	private syncGarage(): void {
		if (this.garage.active) this.garage.refresh();
		const { vehicleId } = this.player;
		const allowed = drivableCar(this.progressStore.getState().progress, vehicleId);
		if (allowed !== vehicleId) this.selectVehicle(allowed);
		else if (this.player.isOutdated) {
			this.player.refit();
			this.scoreKeeper.finish("saida");
			this.measureCar(vehicleId);
		}
	}

	/** O veículo apareceu por inteiro: parado, o conta-giros faz a varredura da partida */
	private onVehicleReveal(): void {
		if (!this.reducedMotion && !this.garage.active && Math.abs(this.player.getTelemetry().forwardSpeed) < 1)
			this.ui.sweepGauges();
	}

	/** Atalho do teclado e do controle */
	private pickVehicle(id: string): void {
		if (canDrive(this.progressStore.getState().progress, id)) this.selectVehicle(id);
		else this.ui.notify(`${getVehicleDefinition(id)!.name}: à venda em Esc > Garagem`);
	}

	/** Na garagem, a câmera vai à vaga do carro, e ele só entra em uso quando o jogador confirma */
	private selectVehicle(id: string): void {
		// já de saída com ele: nada muda
		if (this.garage.active && !this.garage.choosing && id === this.player.vehicleId) return;
		if (this.garage.active && this.garage.lookAtCar(id)) return;
		if (this.canPlayDawn()) this.vehicleDawn = this.playVehicleDawn();
		this.useCar(id);
	}

	private useCar(id: string): void {
		this.scoreKeeper.finish("saida");
		this.settings.set("game", { vehicleId: id });
		this.menuStore?.set({ vehicleId: id });
		void this.player.changeVehicle(id);
		this.measureCar(id);
	}

	/** Leva o carro para perto da próxima ponte ou do próximo túnel da estrada; de outra pista, vai para ela */
	private visit(kind: StructureKind): Promise<void> {
		return this.goTo(this.environment.road ? {} : { trackId: "estrada" }, () => {
			const { environment, player } = this;
			const { path, structures, origin } = environment.road!;
			const from = player.physics.chassisBody.getPosition({ x: 0, y: 0, z: 0 });
			const place = { along: 0, offset: 0 };
			locateOnRoad(path, from.x + origin.x, from.z + origin.z, place);
			const next = structures.next(kind, (place.along + VISIT.before) / ROW_STEP + VISIT.slack);
			const pose = createRoadPose();
			placeOnRoad(path, next.from * ROW_STEP - VISIT.before, VISIT.lane, pose);
			const { position, forward } = pose;
			const target = { x: position.x - origin.x, y: position.y, z: position.z - origin.z };
			// monta o que há em volta antes de o carro chegar
			const shift = environment.follow(target);
			player.arrive({ x: target.x - (shift?.x ?? 0), y: target.y, z: target.z - (shift?.z ?? 0) }, forward);
		});
	}

	/**
	 * Troca de lugar: sob a madrugada, o cenário muda e o carro vai para outro ponto; a onda revela o lugar novo
	 * @param arrive põe o carro no lugar; sem ele, na largada
	 */
	private async goTo(
		{ trackId, ...road }: Partial<Place>,
		arrive = () => this.player.returnToStart(),
	): Promise<void> {
		if (trackId === GARAGE) this.settings.set("game", road);
		else this.settings.set("game", trackId ? { ...road, trackId } : road);
		this.location = trackId ?? this.settings.getState().game.trackId;
		this.menuStore?.set({ place: this.location });
		const animated = this.canPlayDawn();
		if (animated) {
			await this.player.turnToLight();
			this.dawn.cover();
		}
		// sem animação, a madrugada só esconde o lugar enquanto ele carrega; na abertura, ela já está lá
		const covers = !animated && !this.dawn.active;
		if (covers) this.dawn.cover();
		this.garage.exit();
		this.environment.setPlace(this.place);
		this.scoreKeeper.setRoad(this.environment.road);
		if (this.location === GARAGE) this.garage.enter();
		else {
			this.cameraController.setMode(this.settings.getState().camera.mode);
			arrive();
		}
		this.rebuildTraffic();
		this.cameraController.snap();
		if (covers) {
			await this.environment.trackReady;
			this.dawn.drop();
		}
		if (!animated) return;
		await Promise.all([this.waitNight(), this.environment.trackReady]);
		await this.dawn.reveal();
		this.player.revealModel();
	}

	private async tuneCar(vehicleId: string): Promise<void> {
		if (this.location !== GARAGE) await this.goTo({ trackId: GARAGE });
		// o jogador pode ter saído durante a chegada
		if (this.location === GARAGE && this.garage.lookAtCar(vehicleId)) this.garage.tune();
	}

	/** Trocar de modo encerra a corrida em curso */
	private applyScoring(scoring: GameSettings["game"]["scoring"]): void {
		this.scoreKeeper.finish("saida");
		this.scoreKeeper.enabled = scoring !== "off";
		if (scoring !== "off") this.scoreKeeper.run.mode = scoring;
		this.scoreKeeper.setRoad(this.environment.road);
	}

	/** Mede a classe do carro em segundo plano; uma corrida que acabar antes espera por ela */
	private measureCar(vehicleId: string): void {
		const build = buildOf(carOf(this.progressStore.getState().progress, vehicleId));
		const index = this.figures.get(vehicleId, getVehicleDefinition(vehicleId)!, build).then(
			({ lap }) => performanceIndex(lap),
			() => null,
		);
		this.carIndex = index;
		this.measuredIndex = null;
		this.showBestRuns();
		void index.then((value) => {
			if (this.carIndex !== index) return;
			this.measuredIndex = value;
			this.showBestRuns();
		});
	}

	/** Leva ao placar as melhores corridas na classe do carro */
	private showBestRuns(): void {
		const index = this.measuredIndex;
		const { runs } = this.progressStore.getState().progress;
		const best = { ...EMPTY_PROGRESS.runs };
		if (index !== null) for (const mode of RUN_MODE_IDS) best[mode] = runsOfClass(runs[mode], classOf(index));
		this.ui.setBestRuns(best, index);
	}

	private async onRunEnd(result: RunResult): Promise<void> {
		const { vehicleId } = this.player;
		const index = await this.carIndex;
		// uma passada rápida acima da velocidade mínima não é uma corrida
		if (creditsFor(result.points) === 0) return;
		const { progress } = this.progressStore.getState();
		const name = index === null ? null : classOf(index);
		const best = runsOfClass(progress.runs[result.mode], name);
		const summary = summarize(result, best, index, classPrize(progress, index));
		const run = { points: result.points, vehicleId, index };
		this.ui.showSummary(summary);
		void this.progressStore.commit(`corrida:${Date.now()}`, (progress) => finishRun(progress, result.mode, run));
	}

	private async onCruisePay(credits: number): Promise<void> {
		const balance = await this.progressStore.earnDriving(credits);
		this.ui.notify(`+${credits} créditos pelo passeio · ${balance.toLocaleString("pt-BR")} no total`);
	}

	private rebuildTraffic(): void {
		const { traffic, roadSeed } = this.settings.getState().game;
		this.trafficLayer.rebuild(this.location === "rodovia" ? this.environment.road : null, traffic, roadSeed);
	}

	/** Na abertura, a madrugada já está na tela ou o passeio mostra o carro */
	private canPlayDawn(): boolean {
		return !this.dawn.active && !this.cameraController.isInspecting && !this.reducedMotion;
	}

	private waitNight(): Promise<void> {
		return new Promise((resolve) => setTimeout(resolve, NIGHT_TIME));
	}

	/** Amanhecer da troca de carro: resolve quando a onda já passou pelo novo, que então pode receber a pintura */
	private async playVehicleDawn(): Promise<void> {
		this.dawn.cover();
		await this.waitNight();
		await this.dawn.reveal();
	}

	/** Muda uma assistência do carro atual e mostra a escolha */
	private changeAssists(change: (now: Readonly<AssistSettings>) => Partial<AssistSettings>): void {
		const next = change(this.player.settings);
		this.settings.setVehicle(this.player.vehicleId, next);
		this.ui.notify(describeAssists(next));
	}

	private toggleTransmission(): void {
		const now = TRANSMISSION_MODES.indexOf(this.player.settings.transmission);
		const transmission = TRANSMISSION_MODES[(now + 1) % TRANSMISSION_MODES.length];
		this.settings.setVehicle(this.player.vehicleId, { transmission });
		this.ui.notify(`Câmbio ${TRANSMISSION_NAMES[transmission].toLowerCase()}`);
	}

	private cycleHud(): void {
		const mode = HUD_MODES[(HUD_MODES.indexOf(this.settings.getState().hud.mode) + 1) % HUD_MODES.length];
		this.settings.set("hud", { mode });
		this.ui.notify(`Painel ${HUD_MODE_NAMES[mode].toLowerCase()}`);
	}

	private turnTelemetryPage(step: number): void {
		const { open, page } = this.settings.getState().telemetry;
		if (open) this.settings.set("telemetry", { page: turnPage(page, step) });
	}

	/** Ações discretas do input tratadas por quem é dono de cada uma */
	private bindInputActions(): void {
		const input = this.inputManager;
		const settings = this.settings;
		input.on("togglePause", () => {
			if (this.paused || !this.garage.back()) this.setPaused(!this.paused);
		});
		input.onPointerLost = () => this.setPaused(true);
		// em parte dos navegadores, um botão do controle também libera o som
		input.onPadPress = () => this.audio.start();
		input.device.subscribe((now, before) => this.followPad(now, before));
		input.on("toggleTelemetry", () => settings.set("telemetry", { open: !settings.getState().telemetry.open }));
		input.on("cycleHud", () => this.cycleHud());
		input.on("previousTelemetryPage", () => this.turnTelemetryPage(-1));
		input.on("nextTelemetryPage", () => this.turnTelemetryPage(1));
		input.on("cycleCamera", () => {
			this.cameraController.cycleCameraMode();
			settings.set("camera", { mode: this.cameraController.mode });
		});
		input.on("resetCamera", () => {
			this.cameraController.resetCamera();
			input.tilt.recenter();
		});
		input.on("selectVehicle1", () => this.pickVehicle("bmw_f82"));
		input.on("selectVehicle2", () => this.pickVehicle("mercedes_g63"));
		input.on("resetVehicle", () => this.resetCar());
		input.on("shiftUp", () => this.player.shiftGear(1));
		input.on("shiftDown", () => this.player.shiftGear(-1));
		input.on("toggleTransmission", () => this.toggleTransmission());
		input.on("toggleAudio", () => settings.set("audio", { muted: !settings.getState().audio.muted }));
		input.on("cycleStability", () => this.changeAssists((now) => ({ stability: NEXT_STABILITY[now.stability] })));
		input.on("toggleTraction", () => this.changeAssists((now) => ({ traction: !now.traction })));
		input.on("toggleAbs", () => this.changeAssists((now) => ({ abs: !now.abs })));
	}

	handleResize(): void {
		const width = window.innerWidth;
		const height = window.innerHeight;

		this.camera.aspect = width / height;
		this.camera.updateProjectionMatrix();

		this.applyPixelRatio();
		this.renderer.setSize(width, height, true);
		this.needsRedraw = true;
	}

	private applyPixelRatio(): void {
		const plain = this.handheld ? HANDHELD_PIXEL_RATIO : 1;
		const native = Math.min(window.devicePixelRatio, this.graphics.highDensity ? MAX_PIXEL_RATIO : plain);
		const { resolutionScale } = this.settings.getState().graphics;
		this.renderer.setPixelRatio(native * resolutionScale * (this.adaptiveResolution?.scale ?? 1));
	}

	gameLoop(now: number): void {
		requestAnimationFrame(this.gameLoopBound);
		const { frameLimit } = this.settings.getState().graphics;
		if (frameLimit > 0) {
			if (now < this.nextFrame - FRAME_LIMIT_SLACK) return;
			// pela agenda, e não pelo último quadro: numa tela de 144 Hz, a média ainda chega ao limite
			this.nextFrame = Math.max(this.nextFrame, now - 1000 / frameLimit) + 1000 / frameLimit;
		}

		// deltaTime real (segundos)
		let deltaTime = (now - this.lastTime) / 1000;
		this.lastTime = now;

		if (this.paused) {
			this.inputManager.update();
			this.scrollScreen(deltaTime);
			if (this.needsRedraw) this.redrawPaused();
			return;
		}

		const interval = deltaTime;
		const { performanceManager } = this;
		performanceManager.begin(interval);
		if (this.adaptiveResolution?.update(deltaTime)) this.applyPixelRatio();

		// limitar deltaTime para evitar saltos grandes
		if (deltaTime > 0.1) {
			deltaTime = 0.1;
		}

		// ler dispositivos de entrada antes de qualquer consumidor
		this.inputManager.update();
		if (this.garage.choosing) this.scrollScreen(deltaTime);
		this.garage.readControls(this.inputManager.frame);

		this.followVehicle();
		performanceManager.lap("mundo");

		// atualizar fisica
		this.physicsManager.update(deltaTime);
		performanceManager.lap("física");
		const { speed } = this.player.getTelemetry();
		// parado, a suspensão assentando não conta como distância
		if (speed > 0.5) this.progressStore.drive(this.player.vehicleId, speed * deltaTime, deltaTime);

		const { viewpoint } = this.cameraController;
		this.scoreKeeper.interior = this.player.interior = viewpoint === "cabin";
		// atualizar lógica do Jogo (componentes)
		this.update(deltaTime);
		performanceManager.lap("cena");

		this.audio.setViewpoint(viewpoint);
		this.audio.update(deltaTime);
		this.updateRumble(deltaTime);
		performanceManager.lap("som");

		// atualizar UI
		this.ui.updateScore(deltaTime, this.scoreKeeper);
		this.ui.updatePlayerInfo(deltaTime, this.player);
		performanceManager.lap("painel");

		// renderizar cena (Three.js)
		performanceManager.beginDraw();
		this.render();
		performanceManager.endDraw();
	}

	/** O analógico direito rola a tela aberta */
	private scrollScreen(deltaTime: number): void {
		this.ui.scroll(-this.inputManager.look.pitchRate * SCROLL_SPEED * deltaTime);
	}

	/** O carro na mão do jogador, pelos motores do controle */
	private updateRumble(deltaTime: number): void {
		const { pad, device } = this.inputManager;
		const assists = this.player.getAssists();
		const { rumbleSignals } = this;
		rumbleSignals.telemetry = this.player.getTelemetry();
		rumbleSignals.impact = this.audio.impact;
		rumbleSignals.absActive = assists.absActive;
		rumbleSignals.tractionActive = assists.tractionActive;
		const feel = this.drivingFeel.update(deltaTime, rumbleSignals);
		const inHand = this.paused || this.garage.choosing ? "keys" : device.getState().device;
		if (inHand === "keys") this.rumble.stop();
		else if (inHand === "touch") {
			if (this.settings.getState().touch.vibration) this.rumble.knock(feel, this.lastTime);
		} else this.rumble.update(pad?.source ?? null, feel, this.lastTime);
	}

	/** Avisa quando um controle chega e para o jogo quando o que está em uso some */
	private followPad(now: DeviceState, before: DeviceState): void {
		if (now.padId === before.padId) return;
		if (now.padId === null) {
			this.ui.notify("Controle desconectado");
			if (now.device === "pad" && !this.garage.choosing) this.setPaused(true);
		} else {
			this.ui.notify(
				now.padMapped ? `${padName(now.padId)} conectado` : "Controle novo: configure em Esc > Controles",
			);
		}
	}

	/** A pista cresce com o carro; longe da origem, o zero do mundo anda até ele */
	private followVehicle(): void {
		const shift = this.environment.follow(this.player.physics.chassisBody.getPosition(this.vehiclePosition));
		if (!shift) return;
		this.player.shiftOrigin(shift.x, shift.z);
		this.motion.shiftOrigin(shift.x, shift.z);
	}

	/** Um quadro com o tempo parado: a câmera pode ter mudado no menu */
	private redrawPaused(): void {
		this.needsRedraw = false;
		this.cameraController.update(0);
		this.lightingManager.update(0);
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
		this.dawn.update(deltaTime, this.player.chassisPose, this.player.getDefinition().physics.size.x / 2);
		this.opening.update(deltaTime);
		this.garage.update();
		this.renderer.toneMappingExposure = this.exposure * this.cameraController.fade;
	}

	render(): void {
		if (!this.canRender) {
			this.renderer.clear();
			return;
		}
		this.environment.garage?.drawReflection(this.camera);
		if (this.postProcessing) this.postProcessing.render();
		else this.renderer.render(this.scene, this.camera);
	}
}

// Iniciar o jogo
async function initGame(): Promise<void> {
	try {
		const game = new Game();
		// o teste de desempenho (tools/perf) conduz o jogo por aqui
		if (new URLSearchParams(window.location.search).has("dev")) Object.assign(window, { jogo: game });
		await game.initialize();
	} catch (error) {
		console.error("Erro ao inicializar: ", error);
	}
}

void initGame();
