import * as THREE from "three";
import { PhysicsWorld } from "../physics/PhysicsWorld";
import { CameraConfig, CameraMode, getVehicleDefinition, VehicleDefinition } from "../data/vehicles";
import { sameBuild, STOCK_BUILD, VehicleBuild } from "../data/vehicles/build";
import { buildVehicle } from "../game/garage/buildVehicle";
import { InputFrame } from "../input/InputFrame";
import type { ShadowCaster } from "../render/garage/CarShadows";
import LightCar from "../render/LightCar";
import type VehicleManager from "../managers/VehicleManager";
import VehicleView, { WheelPose, ModelPreparation, Pose } from "../render/VehicleView";
import { DEFAULT_STEERING } from "../input/steering";
import { CounterSteerSettings, DEFAULT_COUNTER_STEER } from "../vehicle/assists/counterSteer";
import DriverAssists from "../vehicle/assists/DriverAssists";
import { driveStep } from "../vehicle/driveStep";
import VehicleControl from "../vehicle/VehicleControl";
import VehiclePhysics from "../vehicle/VehiclePhysics";
import { createVehicleState, VehicleState } from "../vehicle/VehicleState";
import { createVehicleSettings, VehicleSettings } from "../vehicle/VehicleSettings";
import SafePoint from "../vehicle/SafePoint";
import { VehicleTelemetry } from "../vehicle/VehicleTelemetry";
import Entity from "./Entity";
import { SurfaceProbe } from "../world/SurfaceProbe";

/**
 * Veículo do jogador: liga input, controle (VehicleControl), física (VehiclePhysics) e visual (VehicleView)
 */
export default class Player extends Entity {
	private readonly input: Readonly<InputFrame>;
	private physicsManager: PhysicsWorld;

	private currentVehicleId: string;
	private vehicleData!: VehicleDefinition;
	private build!: VehicleBuild;
	private state!: VehicleState;
	private control!: VehicleControl;
	private assists!: DriverAssists;
	private safePoint!: SafePoint;
	/** Escolhas do motorista para cada carro, por id */
	private readonly vehicleSettings = new Map<string, Readonly<VehicleSettings>>();
	/** Ajuste fino do contraesterço automático, comum a todos os veículos */
	counterSteer: Readonly<CounterSteerSettings> = DEFAULT_COUNTER_STEER;
	/** Rapidez da direção em velocidade, comum a todos os carros (1 = padrão) */
	steeringSpeed = DEFAULT_STEERING.speed;

	public physics!: VehiclePhysics;
	private readonly view: VehicleView;

	declare public mesh: THREE.Object3D;

	// Callback para atualização do veículo no step da física
	private physicsPreStepCallback: ((dt: number) => void) | null = null;

	constructor(
		scene: THREE.Scene,
		input: Readonly<InputFrame>,
		physicsManager: PhysicsWorld,
		private readonly surface: SurfaceProbe,
		preparation: ModelPreparation | null = null,
		lightCar: LightCar | null = null,
		vehicleId = "bmw_f82",
		/** Peças instaladas em cada carro, por id; lidas quando o carro é montado */
		private readonly buildOf: (vehicleId: string) => VehicleBuild = () => STOCK_BUILD,
		/** O mesmo de quem mais mostra carros, para os modelos serem um só na placa de vídeo */
		vehicleManager?: VehicleManager,
	) {
		super(scene);
		this.input = input;
		this.physicsManager = physicsManager;
		this.view = new VehicleView(scene, physicsManager, surface, vehicleManager, preparation, lightCar);

		this.currentVehicleId = vehicleId;
		this.initVehicle();
		this.view.setVehicle(this.vehicleData, this.physics);
		this.mesh = this.view.mesh;
		this.addToScene();
		void this.loadVehicle();
	}

	/**
	 * Cria definição, estado, controle e física do veículo atual
	 */
	private initVehicle(): void {
		const stock = getVehicleDefinition(this.currentVehicleId);
		if (!stock) throw new Error(`Configuração do veículo ${this.currentVehicleId} não encontrada.`);

		this.build = this.buildOf(this.currentVehicleId);
		const definition = buildVehicle(stock, this.build);
		this.vehicleData = definition;
		this.state = createVehicleState(definition.powertrain.idleRpm);
		this.control = new VehicleControl(definition, this.state);
		this.physics = new VehiclePhysics(this.physicsManager, this.surface, definition);
		this.assists = new DriverAssists(definition, this.settings);
		this.safePoint = new SafePoint(this.physics, this.surface);
		this.control.powertrain.gears.mode = this.settings.transmission;

		// controle por passo: InputFrame do quadro → volante e forças → controlador
		this.physicsPreStepCallback = (dt: number) => {
			this.physics.updateTelemetry(dt, this.state);
			this.safePoint.step();
			this.physics.savePreviousWheelStates();
			this.updateControl(dt);
			this.physics.updateVehicle(dt);
		};
		this.physicsManager.addPreStepCallback(this.physicsPreStepCallback);
	}

	private async loadVehicle(): Promise<void> {
		await this.view.load();
		this.mesh = this.view.mesh;
	}

	/**
	 * Controle do veículo a cada passo de física (dt fixo, s)
	 */
	private updateControl(dt: number): void {
		this.control.steering.speed = this.steeringSpeed;
		driveStep(this.physics, this.control, this.assists, this.input, this.counterSteer, dt);
	}

	/**
	 * Atualizar a visualização do veículo (por quadro; o controle roda em updateControl)
	 */
	update(deltaTime: number): void {
		this.view.update(deltaTime);
		this.mesh = this.view.mesh;
	}

	/**
	 * Remove o controle do pré-passo e os objetos do veículo atual do mundo físico
	 */
	private cleanupCurrentVehicle(): void {
		if (this.physicsPreStepCallback) {
			this.physicsManager.removePreStepCallback(this.physicsPreStepCallback);
			this.physicsPreStepCallback = null;
		}
		this.physics.destroy();
	}

	/**
	 * Alterar o veículo atual; o novo fica parado no lugar do anterior
	 */
	changeVehicle(vehicleId: string): Promise<void> | boolean {
		if (!getVehicleDefinition(vehicleId)) {
			console.error(`Veículo ${vehicleId} não encontrado no catálogo`);
			return false;
		}

		this.currentVehicleId = vehicleId;
		this.rebuild();
		this.view.setVehicle(this.vehicleData, this.physics);
		this.mesh = this.view.mesh;
		return this.loadVehicle();
	}

	/**
	 * Remonta o carro no lugar em que está, parado, se as peças ou os ajustes mudaram
	 */
	refit(): void {
		if (!this.isOutdated) return;
		this.rebuild();
		this.view.refit(this.vehicleData, this.physics);
	}

	/** Troca a física do carro, parado no mesmo lugar */
	private rebuild(): void {
		const position = this.physics.chassisBody.getPosition(new THREE.Vector3());
		const { x, z } = this.physics.forwardDirection();
		this.cleanupCurrentVehicle();
		this.initVehicle();
		this.physics.placeOnSurface(position, { x, z });
	}

	/** As peças ou os ajustes guardados não são os que o carro tem */
	get isOutdated(): boolean {
		return !sameBuild(this.buildOf(this.currentVehicleId), this.build);
	}

	/** Volta parado ao último ponto seguro da via; onde não há via, endireita o carro no lugar */
	resetCar(): void {
		this.safePoint.restore();
		this.assists.reset();
	}

	/** Leva o carro parado à largada, depois de a pista mudar por baixo dele */
	returnToStart(): void {
		this.arrive(VehiclePhysics.START_POSITION, { x: 1, z: 0 });
	}

	/** Põe o carro parado em outro ponto do mundo (m, na cena), virado para `direction` */
	arrive(
		position: Readonly<{ x: number; y: number; z: number }>,
		direction: Readonly<{ x: number; z: number }>,
	): void {
		this.safePoint.forget();
		this.physics.placeOnSurface(position, direction);
		this.assists.reset();
		this.view.clearEffects();
	}

	/** O zero do mundo andou (m); o corpo físico já recuou com os outros */
	shiftOrigin(x: number, z: number): void {
		this.safePoint.shiftOrigin(x, z);
		this.view.shiftOrigin(x, z);
	}

	/** Escolhas do motorista para o veículo atual */
	get settings(): Readonly<VehicleSettings> {
		let settings = this.vehicleSettings.get(this.currentVehicleId);
		if (!settings) this.vehicleSettings.set(this.currentVehicleId, (settings = createVehicleSettings()));
		return settings;
	}

	/** Pede uma marcha acima (+1) ou abaixo (−1) */
	shiftGear(direction: 1 | -1): void {
		this.control.powertrain.gears.request(direction);
	}

	/** Eletrônica do veículo atual: o que está ligado e o que está agindo */
	getAssists(): Readonly<DriverAssists> {
		return this.assists;
	}

	/** Id do veículo atual no catálogo */
	get vehicleId(): string {
		return this.currentVehicleId;
	}

	/** Trocas pedidas que o câmbio atual recusou: passariam do giro ou deixariam o motor lento demais */
	get refusedShifts(): number {
		return this.control.powertrain.gears.refusals;
	}

	/** Define a eletrônica e o câmbio de um veículo; se for o atual, vale a partir do próximo passo */
	setSettings(vehicleId: string, settings: Readonly<VehicleSettings>): void {
		this.vehicleSettings.set(vehicleId, settings);
		if (vehicleId !== this.currentVehicleId) return;
		this.assists.settings = settings;
		this.control.powertrain.gears.mode = settings.transmission;
	}

	override getPosition(): THREE.Vector3 {
		return this.mesh.position;
	}

	/** Chamado quando o modelo do veículo termina de aparecer (abertura e trocas) */
	set onVehicleReveal(handler: () => void) {
		this.view.onReveal = handler;
	}

	/** Troca a aparência pela do carro de luz, para a madrugada (DawnTransition); o carro segue dirigível */
	turnToLight(): Promise<void> {
		return this.view.turnToLight();
	}

	/** Devolve o modelo completo pela varredura */
	revealModel(): void {
		this.view.revealModel();
	}

	/** Preferência do sistema por menos movimento: a troca de modelo é direta */
	set reducedMotion(reduced: boolean) {
		this.view.reducedMotion = reduced;
	}

	/** Um modelo igual já está no lugar do próximo carro, que então entra sem transição */
	get standIn(): boolean {
		return this.view.standIn;
	}

	set standIn(standIn: boolean) {
		this.view.standIn = standIn;
	}

	/** O modelo completo já apareceu por inteiro */
	get isModelComplete(): boolean {
		return this.view.isComplete;
	}

	/** Leva os discos de freio pelo menos a esta temperatura (°C), só no visual */
	warmBrakes(temperature: number): void {
		this.view.brakes?.warmTo(temperature);
	}

	/** Acende as luzes de freio com o pedal solto (0–1), só no visual */
	showBrakeLights(level: number): void {
		this.view.brakeLightShow = level;
	}

	/** A câmera está na cabine: só muda o visual */
	set interior(interior: boolean) {
		this.view.interior = interior;
	}

	/** Não desenha o carro; só para o teste de lentidão */
	set hidden(hidden: boolean) {
		this.view.hidden = hidden;
	}

	/** O que faz a sombra do carro no quadro; null se nada dele aparece */
	get shadowCaster(): ShadowCaster | null {
		return this.view.shadowCaster;
	}

	/** Pose do chassi no quadro (+X à frente) */
	get chassisPose(): Pose {
		return this.view.chassisPose;
	}

	/** Pose de cada roda no quadro */
	get wheelPoses(): readonly Readonly<WheelPose>[] {
		return this.view.wheels;
	}

	/** Faíscas dos freios do carro em uso */
	get sparksMesh(): VehicleView["sparksMesh"] {
		return this.view.sparksMesh;
	}

	/** Definição (imutável) do veículo atual, com as peças instaladas */
	getDefinition(): Readonly<VehicleDefinition> {
		return this.vehicleData;
	}

	getCameraConfig(): Record<CameraMode, CameraConfig> {
		return this.vehicleData.cameraSettings;
	}

	/**
	 * Velocidade ao longo da frente do chassi, em km/h (negativa em ré)
	 */
	getCurrentSpeed(): number {
		return this.physics.forwardSpeed() * 3.6;
	}

	/**
	 * Obter o ângulo atual do volante (graus)
	 */
	getWheelAngle(): number {
		return this.physics.wheelSteering(0) * (180 / Math.PI);
	}

	/** Comandos do motorista no quadro */
	getInput(): Readonly<InputFrame> {
		return this.input;
	}

	getTelemetry(): Readonly<VehicleTelemetry> {
		return this.physics.telemetry;
	}

	getMovimentDirection(): THREE.Vector3 {
		const direction = VehiclePhysics.LOCAL_FORWARD.clone();
		direction.applyQuaternion(this.physics.chassisBody.getRotation(new THREE.Quaternion()));
		return direction;
	}
}
