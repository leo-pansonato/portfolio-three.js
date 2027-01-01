import * as THREE from "three";
import { HIGHWAY } from "../data/world/roads";
import { TrackId } from "../data/world/tracks";
import { PhysicsBody, PhysicsWorld } from "../physics/PhysicsWorld";
import { disposeObjects } from "../render/disposeObjects";
import Ground from "../render/Ground";
import GroundTextures, { TextureDetail } from "../render/GroundTextures";
import EnvironmentFilter from "../render/EnvironmentFilter";
import NightStage from "../render/NightStage";
import Sky, { ENVIRONMENT_WIDTH } from "../render/Sky";
import type RoadWorld from "../world/RoadWorld";
import { SurfaceProbe } from "../world/SurfaceProbe";
import GameComponent from "./GameComponent";
import RoadTrack from "./tracks/RoadTrack";
import TestTrack from "./tracks/TestTrack";
import { OriginShift, Track, TrackContext } from "./tracks/Track";
import YardTrack from "./tracks/YardTrack";

const TRACK_TYPES: Readonly<Record<TrackId, (context: TrackContext) => Track>> = {
	patio: (context) => new YardTrack(context),
	estrada: (context) => new RoadTrack(context),
	rodovia: (context) => new RoadTrack(context, HIGHWAY),
	prova: (context) => new TestTrack(context),
};

/** Pista e, na estrada sem fim, qual delas */
export interface Place {
	readonly trackId: TrackId;
	readonly roadSeed: number;
}

/** Barreira de testes: metades do comprimento, da altura e da espessura (m); entra no piso para servir em relevo */
const BARRIER = { x: 30, y: 2, z: 0.3 };
/** Quanto da barreira fica acima do ponto em que é posta (m) */
const BARRIER_HEIGHT = 1.1;

/**
 * Ambiente de jogo: dono do céu, do piso visual, da pista em uso e da barreira de testes
 */
export default class Environment extends GameComponent {
	private readonly scene: THREE.Scene;
	private readonly physicsWorld: PhysicsWorld;
	private readonly ground = new Ground();
	private track: Track;
	private barrier: { mesh: THREE.Mesh; body: PhysicsBody } | null = null;
	/** Piso que as rodas consultam, o da pista em uso: a referência continua valendo quando ela muda */
	readonly surface: SurfaceProbe = {
		sample: (x, z, maxY, out) => this.track.surface.sample(x, z, maxY, out),
		roadDirection: (x, z, margin, out) => this.track.surface.roadDirection?.(x, z, margin, out) ?? false,
	};
	private sky: Sky | null = new Sky();
	private fallbackLight: THREE.HemisphereLight | null = null;
	/** Dono do mapa de iluminação da cena */
	private filter: EnvironmentFilter | null = null;
	private disposed = false;
	/** Resolve com a iluminação e o piso definitivos na cena: false se faltou arquivo e os shaders mudaram; não rejeita */
	readonly ready: Promise<boolean>;

	constructor(
		scene: THREE.Scene,
		physicsWorld: PhysicsWorld,
		private readonly renderer: THREE.WebGLRenderer | null = null,
		private readonly night: NightStage | null = null,
		private place: Place = { trackId: "patio", roadSeed: 1 },
		private textureDetail: TextureDetail = { maxSize: Infinity, anisotropy: 8 },
	) {
		super();
		this.scene = scene;
		this.physicsWorld = physicsWorld;

		this.scene.add(this.ground.mesh, this.sky!.mesh);
		this.track = this.createTrack();
		if (renderer) {
			// tudo o que entra na chave dos shaders já na forma final: eles compilam enquanto os arquivos baixam
			this.filter = new EnvironmentFilter(renderer, ENVIRONMENT_WIDTH);
			this.scene.environment = this.filter.target.texture;
			this.ground.expectAll();
		}
		this.ready = this.load();
	}

	private createTrack(): Track {
		const { scene, physicsWorld, ground, night } = this;
		const { trackId, roadSeed } = this.place;
		return TRACK_TYPES[trackId]({ scene, physicsWorld, ground, night, roadSeed });
	}

	/** Troca a pista; quem dirige precisa voltar à largada */
	setPlace(place: Place): void {
		if (place.trackId === this.place.trackId && place.roadSeed === this.place.roadSeed) return;
		this.place = place;
		this.track.dispose();
		this.removeBarrier();
		this.track = this.createTrack();
	}

	/** Via da pista em uso, nas estradas sem fim */
	get road(): RoadWorld | null {
		return this.track.world ?? null;
	}

	/** Resolve quando a pista em uso está montada até onde a vista alcança */
	get trackReady(): Promise<void> {
		return this.track.ready ?? Promise.resolve();
	}

	/**
	 * Antes da física de cada quadro: a pista acompanha o carro.
	 * @returns quanto o zero do mundo andou, se andou; cena e corpos daqui já recuaram, falta o que é do carro
	 */
	follow(position: Readonly<{ x: number; z: number }>): OriginShift | null {
		const shift = this.track.follow?.(position.x, position.z) ?? null;
		if (!shift) return null;
		this.physicsWorld.shiftOrigin(shift.x, shift.z);
		this.night?.shiftOrigin(shift.x, shift.z);
		if (this.barrier) {
			this.barrier.mesh.position.x -= shift.x;
			this.barrier.mesh.position.z -= shift.z;
		}
		return shift;
	}

	/** Uma malha de cada material do piso, para compilar os das outras pistas antes de elas aparecerem */
	get groundSamples(): THREE.Object3D {
		return this.ground.samples;
	}

	/** Compila os shaders que preparam a iluminação */
	async compileLighting(): Promise<void> {
		if (this.renderer) await Promise.all([this.filter?.compile(), this.sky?.compile(this.renderer)]);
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
			renderer &&
				this.tryLoad(
					"as texturas do piso",
					GroundTextures.load("textures/ground", renderer, this.textureDetail),
				),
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

	/** Troca as texturas do piso pelas de outra nitidez; as antigas ficam até as novas chegarem */
	async setTextureDetail(detail: TextureDetail): Promise<void> {
		const { maxSize, anisotropy } = this.textureDetail;
		if (!this.renderer || (detail.maxSize === maxSize && detail.anisotropy === anisotropy)) return;
		this.textureDetail = detail;
		await this.ready;
		const loading = GroundTextures.load("textures/ground", this.renderer, detail);
		const textures = await this.tryLoad("as texturas do piso", loading);
		if (!textures) return;
		if (this.disposed || detail !== this.textureDetail) textures.dispose();
		else this.ground.setTextures(textures);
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
			const body = this.physicsWorld.createRigidBody({ type: "static", position: { x: 0, y: 0, z: 0 } });
			this.physicsWorld.createCollider({ shape: "cuboid", halfExtents: BARRIER }, body);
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

	private removeBarrier(): void {
		if (!this.barrier) return;
		disposeObjects([this.barrier.mesh]);
		this.physicsWorld.removeRigidBody(this.barrier.body);
		this.barrier = null;
	}

	/** Remove da cena e do mundo físico o que o ambiente criou e libera geometrias, materiais e o céu */
	dispose(): void {
		if (this.disposed) return;
		this.disposed = true;

		this.track.dispose();
		this.removeBarrier();
		this.ground.dispose();

		this.sky?.dispose();
		this.sky = null;
		this.fallbackLight?.removeFromParent();
		this.fallbackLight = null;
		this.scene.environment = null;
		this.filter?.dispose();
		this.filter = null;
	}
}
