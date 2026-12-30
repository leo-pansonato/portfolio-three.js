import * as THREE from "three";
import { PhysicsWorld } from "../physics/PhysicsWorld";
import { CameraConfig, CameraMode, getVehicleDefinition, VehicleDefinition } from "../data/vehicles";
import { InputFrame } from "../input/InputFrame";
import LightCar from "../render/LightCar";
import VehicleView, { ModelPreparation, Pose } from "../render/VehicleView";
import { CounterSteerSettings, DEFAULT_COUNTER_STEER } from "../vehicle/assists/counterSteer";
import DriverAssists, { AssistSettings, createAssistSettings } from "../vehicle/assists/DriverAssists";
import VehicleControl from "../vehicle/VehicleControl";
import VehiclePhysics from "../vehicle/VehiclePhysics";
import { createVehicleState, VehicleState } from "../vehicle/VehicleState";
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
	private state!: VehicleState;
	private control!: VehicleControl;
	private assists!: DriverAssists;
	/** Escolhas de assistência de cada carro, por id */
	private readonly assistSettings = new Map<string, AssistSettings>();
	/** Ajuste fino do contraesterço automático, comum a todos os veículos */
	counterSteer: Readonly<CounterSteerSettings> = DEFAULT_COUNTER_STEER;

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
	) {
		super(scene);
		this.input = input;
		this.physicsManager = physicsManager;
		this.view = new VehicleView(scene, physicsManager, undefined, preparation, lightCar);

		this.currentVehicleId = vehicleId;
		this.initVehicle();
		this.addToScene();
		void this.loadVehicle();
	}

	/**
	 * Cria definição, estado, controle, física e placeholders visuais do veículo atual
	 */
	private initVehicle(): void {
		const definition = getVehicleDefinition(this.currentVehicleId);
		if (!definition) throw new Error(`Configuração do veículo ${this.currentVehicleId} não encontrada.`);

		this.vehicleData = definition;
		this.state = createVehicleState(definition.powertrain.idleRpm);
		this.control = new VehicleControl(definition, this.state);
		this.physics = new VehiclePhysics(this.physicsManager, this.surface, definition);
		this.assists = new DriverAssists(definition, this.vehicleAssistSettings());

		// controle por passo: InputFrame do quadro → volante e forças → controlador
		this.physicsPreStepCallback = (dt: number) => {
			this.physics.updateTelemetry(dt, this.state);
			this.physics.savePreviousWheelStates();
			this.updateControl(dt);
			this.physics.updateVehicle(dt);
		};
		this.physicsManager.addPreStepCallback(this.physicsPreStepCallback);

		this.view.setVehicle(definition, this.physics);
		this.mesh = this.view.mesh;
	}

	private async loadVehicle(): Promise<void> {
		await this.view.load();
		this.mesh = this.view.mesh;
	}

	/**
	 * Controle do veículo a cada passo de física (dt fixo, s)
	 */
	private updateControl(dt: number): void {
		const physics = this.physics;
		const { steering, counterSteer } = this.assists.settings;
		this.control.steeringHelp = steering;
		this.control.counterSteer = counterSteer ? this.counterSteer : null;
		const commands = this.control.step(
			this.input,
			physics.forwardSpeed(),
			dt,
			physics.drivenWheelSpeed(),
			physics.engineRpm(),
			physics.frontTravelAngle(),
			physics.rearTravelAngle(),
		);
		this.assists.step(commands, physics.telemetry, dt);
		physics.applyCommands(commands, dt);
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
	 * Alterar o veículo atual
	 */
	changeVehicle(vehicleId: string): Promise<void> | boolean {
		if (!getVehicleDefinition(vehicleId)) {
			console.error(`Veículo ${vehicleId} não encontrado no catálogo`);
			return false;
		}

		this.cleanupCurrentVehicle();
		this.currentVehicleId = vehicleId;
		this.initVehicle();

		return this.loadVehicle();
	}

	resetCar(): void {
		this.physics.reset();
		this.assists.reset();
	}

	private vehicleAssistSettings(): AssistSettings {
		let settings = this.assistSettings.get(this.currentVehicleId);
		if (!settings) this.assistSettings.set(this.currentVehicleId, (settings = createAssistSettings()));
		return settings;
	}

	/** Eletrônica do veículo atual: o que está ligado e o que está agindo */
	getAssists(): Readonly<DriverAssists> {
		return this.assists;
	}

	/** Id do veículo atual no catálogo */
	get vehicleId(): string {
		return this.currentVehicleId;
	}

	/** Define a eletrônica de um veículo; se for o atual, vale a partir do próximo passo */
	setAssists(vehicleId: string, settings: Readonly<AssistSettings>): void {
		this.assistSettings.set(vehicleId, { ...settings });
		if (vehicleId === this.currentVehicleId) this.assists.settings = this.vehicleAssistSettings();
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

	/** O modelo completo já apareceu por inteiro */
	get isModelComplete(): boolean {
		return this.view.isComplete;
	}

	/** Leva os discos de freio pelo menos a este calor (0–1), só no visual */
	warmBrakes(heat: number): void {
		this.view.brakes?.warmTo(heat);
	}

	/** Acende as luzes de freio com o pedal solto (0–1), só no visual */
	showBrakeLights(level: number): void {
		this.view.brakeLightShow = level;
	}

	/** Pose do chassi no quadro (+X à frente) */
	get chassisPose(): Pose {
		return this.view.chassisPose;
	}

	/** Definição (imutável) do veículo atual */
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

	getTelemetry(): Readonly<VehicleTelemetry> {
		return this.physics.telemetry;
	}

	getMovimentDirection(): THREE.Vector3 {
		const direction = VehiclePhysics.LOCAL_FORWARD.clone();
		direction.applyQuaternion(this.physics.chassisBody.getRotation(new THREE.Quaternion()));
		return direction;
	}
}
