import * as THREE from "three";
import { PhysicsBody, PhysicsWorld } from "../physics/PhysicsWorld";
import { disposeObjects } from "../render/disposeObjects";
import Ground from "../render/Ground";
import GroundOccluders from "../render/GroundOccluders";
import GroundTextures from "../render/GroundTextures";
import Sky from "../render/Sky";
import GameComponent from "./GameComponent";

/** Lado das caixas (m) */
const OBSTACLE_SIZE = 3;

interface OccludingVehicle {
	addGroundOccluders(occluders: GroundOccluders): void;
}

/**
 * Ambiente de jogo: dono do plano, das caixas (meshes e corpos) e do céu
 */
export default class Environment extends GameComponent {
	private scene: THREE.Scene;
	private physicsWorld: PhysicsWorld;
	private bodies: PhysicsBody[] = [];
	private readonly ground = new Ground();
	private obstacles: THREE.Object3D[] = [];
	private vehicle: OccludingVehicle | null = null;
	private sky: Sky | null = null;
	private environmentMap: THREE.WebGLRenderTarget | null = null;
	private disposed = false;
	/** Resolve com a iluminação e o piso definitivos na cena; não rejeita */
	readonly ready: Promise<void>;

	constructor(
		scene: THREE.Scene,
		physicsWorld: PhysicsWorld,
		private readonly renderer: THREE.WebGLRenderer | null = null,
	) {
		super();
		this.scene = scene;
		this.physicsWorld = physicsWorld;

		this.createPlane();
		this.createObstacles();
		this.ready = this.load();
	}

	createPlane(): void {
		this.scene.add(this.ground.mesh);

		// Plano físico: corpo estático com um cuboid fino (superfície em y = 0)
		const groundBody = this.physicsWorld.createRigidBody({
			type: "static",
			position: { x: 0, y: 0, z: 0 },
		});
		this.physicsWorld.createGroundCollider(groundBody, 0.8, 1000);
		this.bodies.push(groundBody);
	}

	/** Veículo que escurece o piso embaixo dele */
	setVehicle(vehicle: OccludingVehicle): void {
		this.vehicle = vehicle;
	}

	/** Atualiza a oclusão de contato no piso com a pose interpolada do quadro */
	update(_deltaTime: number): void {
		const { occluders } = this.ground;
		occluders.begin();
		if (this.vehicle) this.vehicle.addGroundOccluders(occluders);
		for (const { position, quaternion } of this.obstacles) {
			occluders.add(position, quaternion, OBSTACLE_SIZE / 2, OBSTACLE_SIZE / 2, OBSTACLE_SIZE / 2);
		}
		this.ground.update();
	}

	/**
	 * Céu e texturas do piso, aplicados juntos: cada um muda os shaders, e aplicar aos poucos os recompilaria.
	 * Sem renderer (testes), só o fundo. Falha em um não impede o outro.
	 */
	private async load(): Promise<void> {
		const { renderer } = this;
		const [sky, textures] = await Promise.all([
			this.tryLoad("o céu HDR", Sky.load("textures/sky/dawn_4k")),
			renderer && this.tryLoad("as texturas do piso", GroundTextures.load("textures/ground", renderer)),
		]);
		if (this.disposed) {
			sky?.dispose();
			textures?.dispose();
			return;
		}
		if (textures) this.ground.setTextures(textures);
		if (!sky) return;
		this.sky = sky;
		this.scene.add(sky.mesh);
		if (renderer) {
			this.environmentMap = sky.createEnvironment(renderer);
			this.scene.environment = this.environmentMap.texture;
			this.ground.setHorizon(sky.createHorizon(renderer));
		}
	}

	private async tryLoad<T>(name: string, loading: Promise<T>): Promise<T | null> {
		try {
			return await loading;
		} catch (error) {
			console.error(`Erro ao carregar ${name}`, error);
			return null;
		}
	}

	createObstacles(): void {
		// caixas como obstáculos
		const obstaclePositions = [
			{ x: 5, y: 3, z: 5 },
			{ x: -5, y: 3, z: 8 },
			{ x: 8, y: 3, z: -5 },
		];

		obstaclePositions.forEach((pos) => {
			// Criar caixa visual
			const boxSize = { x: OBSTACLE_SIZE, y: OBSTACLE_SIZE, z: OBSTACLE_SIZE };
			const boxGeometry = new THREE.BoxGeometry(boxSize.x, boxSize.y, boxSize.z);
			const boxMaterial = new THREE.MeshStandardMaterial({
				roughness: 0.4,
				color: 0xaa4444,
			});
			const boxMesh = new THREE.Mesh(boxGeometry, boxMaterial);
			boxMesh.position.set(pos.x, pos.y, pos.z);
			boxMesh.castShadow = true;
			boxMesh.receiveShadow = true;
			this.scene.add(boxMesh);
			this.obstacles.push(boxMesh);

			// Criar corpo físico (massa de 5, como na versão cannon-es)
			const boxBody = this.physicsWorld.createRigidBody({
				type: "dynamic",
				position: { x: pos.x, y: pos.y, z: pos.z },
			});
			this.physicsWorld.createCollider(
				{
					shape: "cuboid",
					halfExtents: { x: boxSize.x / 2, y: boxSize.y / 2, z: boxSize.z / 2 },
					density: 5 / (boxSize.x * boxSize.y * boxSize.z),
				},
				boxBody,
			);

			// Adicionar ao gerenciador de física
			this.physicsWorld.addEntity(boxBody, boxMesh);
			this.bodies.push(boxBody);
		});
	}

	/** Remove da cena e do mundo físico o que o ambiente criou e libera geometrias, materiais e o céu */
	dispose(): void {
		if (this.disposed) return;
		this.disposed = true;

		this.ground.dispose();
		disposeObjects(this.obstacles);
		this.obstacles = [];
		for (const body of this.bodies) this.physicsWorld.removeRigidBody(body);
		this.bodies = [];

		this.sky?.dispose();
		this.sky = null;
		if (this.environmentMap) {
			this.scene.environment = null;
			this.environmentMap.dispose();
			this.environmentMap = null;
		}
	}
}
