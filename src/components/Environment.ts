import * as THREE from "three";
import { PhysicsBody, PhysicsWorld } from "../physics/PhysicsWorld";
import { disposeObjects } from "../render/disposeObjects";
import Ground from "../render/Ground";
import GroundTextures from "../render/GroundTextures";
import EnvironmentFilter from "../render/EnvironmentFilter";
import Sky, { ENVIRONMENT_WIDTH } from "../render/Sky";
import FlatSurface from "../world/FlatSurface";
import { RoadLayout } from "../world/road/RoadLayout";
import { buildRoadCollider, buildRoadMesh } from "../world/road/roadMesh";
import { buildRoadStrip } from "../world/road/RoadStrip";
import RoadSurface from "../world/road/RoadSurface";
import { SurfaceProbe } from "../world/SurfaceProbe";
import GameComponent from "./GameComponent";

/** Lado das caixas (m) */
const OBSTACLE_SIZE = 3;
/** Barreira de testes: metades do comprimento, da altura e da espessura (m); entra no piso para servir em relevo */
const BARRIER = { x: 30, y: 2, z: 0.3 };
/** Quanto da barreira fica acima do ponto em que é posta (m) */
const BARRIER_HEIGHT = 1.1;
/** Metade do lado do piso (m) */
const GROUND_HALF_SIZE = 1000;
/** Vãos desenhados entre duas linhas da grade da via: a malha fica a poucos milímetros da curva que as rodas seguem */
const ROAD_SUBDIVISIONS = 2;

/**
 * Ambiente de jogo: dono do plano, das caixas (meshes e corpos) e do céu
 */
export default class Environment extends GameComponent {
	private scene: THREE.Scene;
	private physicsWorld: PhysicsWorld;
	private bodies: PhysicsBody[] = [];
	private readonly ground = new Ground();
	private obstacles: THREE.Mesh[] = [];
	private barrier: { mesh: THREE.Mesh; body: PhysicsBody } | null = null;
	/** Piso que as rodas consultam; o colisor do plano segura o chassi e os objetos */
	surface: SurfaceProbe = new FlatSurface(GROUND_HALF_SIZE);
	private sky: Sky | null = new Sky();
	private fallbackLight: THREE.HemisphereLight | null = null;
	/** Dono do mapa de iluminação da cena */
	private filter: EnvironmentFilter | null = null;
	private disposed = false;
	/** Resolve com a iluminação e o piso definitivos na cena: false se faltou arquivo e os shaders mudaram; não rejeita */
	readonly ready: Promise<boolean>;

	/** @param road via com relevo no lugar da pista pintada e das caixas */
	constructor(
		scene: THREE.Scene,
		physicsWorld: PhysicsWorld,
		private readonly renderer: THREE.WebGLRenderer | null = null,
		road: RoadLayout | null = null,
	) {
		super();
		this.scene = scene;
		this.physicsWorld = physicsWorld;

		this.createPlane();
		// as caixas ficam onde a via passa
		if (road) this.createRoad(road);
		else this.createObstacles();
		this.scene.add(this.sky!.mesh);
		if (renderer) {
			// tudo o que entra na chave dos shaders já na forma final: eles compilam enquanto os arquivos baixam
			this.filter = new EnvironmentFilter(renderer, ENVIRONMENT_WIDTH);
			this.scene.environment = this.filter.target.texture;
			this.ground.expectAll();
		}
		this.ready = this.load();
	}

	/** Compila os shaders que preparam a iluminação */
	async compileLighting(): Promise<void> {
		if (this.renderer) await Promise.all([this.filter?.compile(), this.sky?.compile(this.renderer)]);
	}

	/** Caixas do cenário */
	get boxes(): readonly THREE.Mesh[] {
		return this.obstacles;
	}

	createPlane(): void {
		this.scene.add(this.ground.mesh);

		// Plano físico: corpo estático com um cuboid fino (superfície em y = 0)
		const groundBody = this.physicsWorld.createRigidBody({
			type: "static",
			position: { x: 0, y: 0, z: 0 },
		});
		this.physicsWorld.createGroundCollider(groundBody, 0.8, GROUND_HALF_SIZE);
		this.bodies.push(groundBody);
	}

	/** Via com relevo: desenho, piso das rodas e malha que segura o chassi, da mesma grade */
	private createRoad(layout: RoadLayout): void {
		const strip = buildRoadStrip(layout);
		this.surface = new RoadSurface(strip, this.surface);
		this.scene.add(this.ground.setRoad(buildRoadMesh(strip, ROAD_SUBDIVISIONS)));
		const collider = buildRoadCollider(strip);
		const body = this.physicsWorld.createRigidBody({ type: "static", position: { x: 0, y: 0, z: 0 } });
		this.physicsWorld.createTrimeshCollider(body, collider.positions, collider.indices);
		this.bodies.push(body);
	}

	/** Malha da via com relevo, se houver */
	get road(): THREE.Mesh | null {
		return this.ground.road;
	}

	/**
	 * Céu e texturas do piso, aplicados juntos: cada um muda os shaders, e aplicar aos poucos os recompilaria.
	 * Sem renderer (testes), só o fundo. Falha em um não impede o outro.
	 */
	private async load(): Promise<boolean> {
		const { renderer, filter } = this;
		const sky = this.sky!;
		const [skyLoaded, textures] = await Promise.all([
			this.tryLoad("o céu HDR", this.loadSky(sky)),
			renderer && this.tryLoad("as texturas do piso", GroundTextures.load("textures/ground", renderer)),
		]);
		if (this.disposed) {
			textures?.dispose();
			return true;
		}
		if (textures) this.ground.setTextures(textures);
		else this.ground.giveUp("asphalt");
		if (!skyLoaded) {
			this.useFallbackLight();
			return false;
		}
		if (!renderer || !filter) return true;
		this.ground.setHorizon(sky.createHorizon(renderer));
		await sky.lightEnvironment(renderer, filter);
		return textures !== null;
	}

	/** Baixa o céu e o deixa pronto para iluminar a cena */
	private async loadSky(sky: Sky): Promise<boolean> {
		await sky.load("textures/sky/dawn_4k");
		// já, e não junto com o piso: o envio espera a fila de shaders, que cresce logo depois
		if (this.renderer && !this.disposed) await Promise.all([sky.upload(this.renderer), sky.compile(this.renderer)]);
		return true;
	}

	/** Sem céu não há luz ambiente, e as sombras ficariam pretas */
	private useFallbackLight(): void {
		this.ground.giveUp("sky");
		this.sky?.dispose();
		this.sky = null;
		this.scene.environment = null;
		this.fallbackLight = new THREE.HemisphereLight(0xb9c6e2, 0x6e5c50, 2.2);
		this.scene.add(this.fallbackLight);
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

	/**
	 * Põe a barreira de testes, um muro reto, ou muda de lugar a que já existe
	 * @param position centro da barreira no nível do piso (m)
	 * @param rotation o comprimento segue o eixo X
	 */
	placeBarrier(position: Readonly<THREE.Vector3>, rotation: Readonly<THREE.Quaternion>): THREE.Mesh {
		if (!this.barrier) {
			const mesh = new THREE.Mesh(
				new THREE.BoxGeometry(2 * BARRIER.x, 2 * BARRIER.y, 2 * BARRIER.z),
				new THREE.MeshStandardMaterial({ roughness: 0.8, color: 0x9a9a96 }),
			);
			mesh.castShadow = true;
			mesh.receiveShadow = true;
			this.scene.add(mesh);
			this.obstacles.push(mesh);
			const body = this.physicsWorld.createRigidBody({ type: "static", position: { x: 0, y: 0, z: 0 } });
			this.physicsWorld.createCollider({ shape: "cuboid", halfExtents: BARRIER }, body);
			this.bodies.push(body);
			this.barrier = { mesh, body };
		}
		const { mesh, body } = this.barrier;
		mesh.position.copy(position);
		mesh.position.y += BARRIER_HEIGHT - BARRIER.y;
		mesh.quaternion.copy(rotation);
		body.setPosition(mesh.position);
		body.setRotation(mesh.quaternion);
		return mesh;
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
		this.fallbackLight?.removeFromParent();
		this.fallbackLight = null;
		this.scene.environment = null;
		this.filter?.dispose();
		this.filter = null;
	}
}
