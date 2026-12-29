import * as THREE from "three";
import { PhysicsBody, PhysicsWorld } from "../physics/PhysicsWorld";
import { disposeObjects } from "../render/disposeObjects";
import Sky from "../render/Sky";
import GameComponent from "./GameComponent";

/**
 * Ambiente de jogo: dono do plano, das caixas (meshes e corpos) e do céu
 */
export default class Environment extends GameComponent {
	private scene: THREE.Scene;
	private physicsWorld: PhysicsWorld;
	private objects: THREE.Object3D[] = [];
	private bodies: PhysicsBody[] = [];
	private sky: Sky | null = null;
	private environmentMap: THREE.WebGLRenderTarget | null = null;
	private disposed = false;

	constructor(
		scene: THREE.Scene,
		physicsWorld: PhysicsWorld,
		private readonly renderer: THREE.WebGLRenderer | null = null,
	) {
		super();
		this.scene = scene;
		this.physicsWorld = physicsWorld;

		this.createPlane();
		void this.loadSky("textures/sky/dawn_4k");
		this.createObstacles();
	}

	createPlane(): void {
		// Plano visual
		const planeGeometry = new THREE.PlaneGeometry(2000, 2000);
		const planeMaterial = new THREE.MeshStandardMaterial({
			color: 0x3a3a3a,
			roughness: 0.7,
		});
		const plane = new THREE.Mesh(planeGeometry, planeMaterial);
		plane.rotation.x = -Math.PI / 2;
		plane.receiveShadow = true;
		this.scene.add(plane);
		this.objects.push(plane);

		// Plano físico: corpo estático com um cuboid fino (superfície em y = 0)
		const groundBody = this.physicsWorld.createRigidBody({
			type: "static",
			position: { x: 0, y: 0, z: 0 },
		});
		this.physicsWorld.createGroundCollider(groundBody, 0.8, 1000);
		this.bodies.push(groundBody);
	}

	/** Fundo e iluminação de ambiente a partir do céu HDR compilado; sem renderer (testes), só o fundo */
	private async loadSky(path: string): Promise<void> {
		let sky: Sky;
		try {
			sky = await Sky.load(path);
		} catch (error) {
			console.error("Erro ao carregar o céu HDR", error);
			return;
		}
		if (this.disposed) {
			sky.dispose();
			return;
		}
		this.sky = sky;
		this.scene.add(sky.mesh);
		if (this.renderer) {
			this.environmentMap = sky.createEnvironment(this.renderer);
			this.scene.environment = this.environmentMap.texture;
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
			const boxSize = { x: 3, y: 3, z: 3 };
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
			this.objects.push(boxMesh);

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

		disposeObjects(this.objects);
		this.objects = [];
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
