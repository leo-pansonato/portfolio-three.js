import * as THREE from "three";
import { BIOMES, LandscapeId } from "../data/biomes/biomes";
import { SkyId, SKIES } from "../data/biomes/skies";
import { HIGHWAY } from "../data/world/roads";
import { GARAGE, PlaceId } from "../data/world/tracks";
import { PhysicsBody, PhysicsWorld, Vec3Like } from "../physics/PhysicsWorld";
import { disposeObjects } from "../render/disposeObjects";
import Ground from "../render/Ground";
import GroundTextures, { TextureDetail } from "../render/GroundTextures";
import BiomeAssets from "../render/BiomeAssets";
import NightStage from "../render/NightStage";
import Sky from "../render/Sky";
import { airLight, sunDirection } from "../render/sunDirection";
import type { VegetationDetail } from "../render/Vegetation";
import { createBiomeBlend } from "../world/biomes/BiomeMap";
import type RoadWorld from "../world/RoadWorld";
import { SurfaceProbe } from "../world/SurfaceProbe";
import GameComponent from "./GameComponent";
import GarageTrack from "./tracks/GarageTrack";
import RoadTrack from "./tracks/RoadTrack";
import TestTrack from "./tracks/TestTrack";
import { OriginShift, Scenery, Track, TrackContext } from "./tracks/Track";
import YardTrack from "./tracks/YardTrack";

const TRACK_TYPES: Readonly<Record<PlaceId, (context: TrackContext) => Track>> = {
	garagem: (context) => new GarageTrack(context),
	patio: (context) => new YardTrack(context),
	estrada: (context) => new RoadTrack(context),
	rodovia: (context) => new RoadTrack(context, HIGHWAY),
	prova: (context) => new TestTrack(context),
};

/** Pista e, nas estradas sem fim, qual delas e por onde passa */
export interface Place {
	readonly trackId: PlaceId;
	readonly roadSeed: number;
	readonly landscape: LandscapeId;
}

/** O que a qualidade gráfica muda no cenário */
export interface SceneryDetail {
	readonly textures: TextureDetail;
	readonly vegetation: VegetationDetail;
	/** Lado da imagem refletida no piso da garagem sobre o da tela; 0 = sem reflexo */
	readonly reflections: number;
}

/** Com o que o cenário é desenhado; sem isto (testes), só as formas */
interface EnvironmentRenderer {
	readonly renderer: THREE.WebGLRenderer;
	readonly detail: SceneryDetail;
	/** Configura os materiais de um objeto que já está na cena e compila os shaders dele */
	readonly prepare: (object: THREE.Object3D) => Promise<void>;
}

/** Luz do sol, que muda com o céu */
export interface Sun {
	/** Cor linear */
	readonly color: THREE.Color;
	intensity: number;
	/** Vetor unitário do chão para o sol */
	readonly direction: THREE.Vector3;
}

/** Compara opções gráficas pelo valor */
const isSame = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const HOME_SKY: SkyId = "amanhecer";
/** Parte da luz do sol que fumaça e poeira devolvem */
const SCATTERED_SUN = 0.26;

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
		roadDirection: (position, margin, out) => this.track.surface.roadDirection?.(position, margin, out) ?? false,
	};
	/** O objeto é sempre o mesmo: quem ilumina a cena pode guardá-lo */
	readonly sun: Sun = {
		color: new THREE.Color(...SKIES[HOME_SKY].sun.color),
		intensity: SKIES[HOME_SKY].sun.intensity,
		direction: sunDirection,
	};
	private sky: Sky | null;
	/** Céus em volta do carro, já pedidos */
	private skies: readonly [SkyId, SkyId] = [HOME_SKY, HOME_SKY];
	private skyReady: Promise<unknown> = Promise.resolve();
	/** Texturas do piso de fora; null enquanto ninguém saiu da garagem */
	private groundReady: Promise<boolean> | null = null;
	/** Nitidez das texturas que estão no piso */
	private groundDetail: TextureDetail | null = null;
	private readonly blend = createBiomeBlend();
	private readonly sunTo = new THREE.Color();
	private readonly airTo = new THREE.Color();
	private fallbackLight: THREE.HemisphereLight | null = null;
	private readonly renderer: THREE.WebGLRenderer | null;
	private detail: SceneryDetail | null;
	private scenery: Scenery | null = null;
	private disposed = false;
	/** Resolve com a iluminação e o piso definitivos na cena: false se faltou arquivo e os shaders mudaram; não rejeita */
	readonly ready: Promise<boolean>;

	constructor(
		scene: THREE.Scene,
		physicsWorld: PhysicsWorld,
		private readonly drawing: EnvironmentRenderer | null = null,
		private readonly night: NightStage | null = null,
		private place: Place = { trackId: "patio", roadSeed: 1, landscape: "campo" },
	) {
		super();
		this.scene = scene;
		this.physicsWorld = physicsWorld;

		this.renderer = drawing?.renderer ?? null;
		this.detail = drawing?.detail ?? null;
		this.sky = new Sky(this.renderer);
		this.scene.add(this.ground.mesh, this.sky.mesh);
		// tudo o que entra na chave dos shaders já na forma final: eles compilam enquanto os arquivos baixam
		this.scene.environment = this.sky.environment;
		if (this.detail) {
			this.scenery = this.createScenery(this.detail);
			this.ground.expectTextures();
		}
		this.track = this.createTrack();
		this.ready = this.load();
	}

	private createScenery({ textures, vegetation, reflections }: SceneryDetail): Scenery {
		const { renderer, prepare } = this.drawing!;
		return { renderer, textures, assets: new BiomeAssets(renderer, textures), vegetation, reflections, prepare };
	}

	private createTrack(): Track {
		const { scene, physicsWorld, ground, night, scenery } = this;
		const { trackId, roadSeed, landscape } = this.place;
		return TRACK_TYPES[trackId]({ scene, physicsWorld, ground, night, roadSeed, landscape, scenery });
	}

	/** Troca a pista; quem dirige precisa voltar à largada */
	setPlace(place: Place): void {
		const { trackId, roadSeed, landscape } = this.place;
		if (place.trackId === trackId && place.roadSeed === roadSeed && place.landscape === landscape) return;
		this.place = place;
		this.track.dispose();
		this.removeBarrier();
		this.track = this.createTrack();
		this.requestSkies(0);
		if (place.trackId !== GARAGE) void this.prepareOutside();
	}

	/** Baixa o que todos os lugares fora da garagem usam, se ainda falta; resolve com false se não veio */
	prepareOutside(): Promise<boolean> {
		this.groundReady ??= this.loadGround().then(async (loaded) => {
			if (loaded || this.disposed) return loaded;
			this.ground.giveUpTextures();
			// os shaders mudaram: sem isto, compilariam no quadro em que o piso aparece
			await this.drawing?.prepare(this.groundSamples);
			return false;
		});
		return this.groundReady;
	}

	/** Via da pista em uso, nas estradas sem fim */
	get road(): RoadWorld | null {
		return this.track.world ?? null;
	}

	/** A garagem, quando é o lugar em uso */
	get garage(): GarageTrack | null {
		return this.track instanceof GarageTrack ? this.track : null;
	}

	/** Resolve quando a pista em uso está montada até onde a vista alcança, com o céu dela */
	get trackReady(): Promise<unknown> {
		return Promise.all([this.track.ready, this.skyReady, this.garage ? null : this.groundReady]);
	}

	/**
	 * Antes da física de cada quadro: a pista acompanha o carro.
	 * @returns quanto o zero do mundo andou, se andou; o cenário e todos os corpos já recuaram, falta o resto do carro
	 */
	follow(position: Readonly<Vec3Like>): OriginShift | null {
		const shift = this.track.follow?.(position.x, position.z, position.y) ?? null;
		this.showSky(position.x - (shift?.x ?? 0));
		if (!shift) return null;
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

	override update(deltaTime: number): void {
		this.track.update?.(deltaTime);
	}

	/** Compila os shaders que preparam a iluminação */
	async compileLighting(): Promise<void> {
		await this.sky?.compile();
	}

	/**
	 * Céu e, fora da garagem, texturas do piso. Sem renderer (testes), só o fundo. Falha em um não impede o outro.
	 * @returns false se algo não veio e os shaders mudaram
	 */
	private async load(): Promise<boolean> {
		this.requestSkies(0);
		const { garage } = this;
		const [skyLoaded, texturesLoaded] = await Promise.all([this.skyReady, garage ? true : this.prepareOutside()]);
		if (this.disposed) return true;
		// sem a sala, o carro fica no piso de fora
		if (garage) void garage.ready.then(() => garage.isBuilt || this.disposed || this.prepareOutside());
		if (!skyLoaded) this.useFallbackLight();
		else this.showSky(0);
		return skyLoaded === true && texturesLoaded;
	}

	/** Texturas do piso na nitidez atual; as antigas ficam até as novas chegarem */
	private async loadGround(): Promise<boolean> {
		const { renderer, detail } = this;
		if (!renderer || !detail) return true;
		const loading = GroundTextures.load("textures/ground", renderer, detail.textures);
		const textures = await this.tryLoad("as texturas do piso", loading);
		if (this.disposed) {
			textures?.dispose();
			return true;
		}
		// a qualidade mudou durante o download
		if (!isSame(detail.textures, this.detail?.textures)) {
			textures?.dispose();
			return this.loadGround();
		}
		if (!textures) return false;
		this.ground.setTextures(textures);
		this.groundDetail = detail.textures;
		return true;
	}

	/** Troca texturas e plantas pelas de outra qualidade */
	async setDetail(detail: SceneryDetail): Promise<void> {
		if (!this.detail || !this.scenery || isSame(detail, this.detail)) return;
		this.detail = detail;
		await Promise.all([this.ready, this.groundReady]);
		if (this.disposed || detail !== this.detail) return;
		const before = this.scenery;
		const sharper = !isSame(detail.textures, before.textures);
		this.scenery = sharper ? this.createScenery(detail) : { ...before, ...detail };
		this.track.setScenery?.(this.scenery);
		if (!sharper) return;
		before.assets.dispose();
		if (this.groundReady && !isSame(detail.textures, this.groundDetail)) await this.loadGround();
	}

	/** Céus do lugar: o da paisagem de trás e o da frente da transição mais próxima; fora das estradas, o do lugar */
	private skiesAt(x: number): readonly [SkyId, SkyId] {
		const { world } = this.track;
		if (!world) {
			const sky = this.place.trackId === GARAGE ? GARAGE : HOME_SKY;
			return [sky, sky];
		}
		const { from, to } = world.biomes.nearest(x + world.origin.x);
		return [BIOMES[from].sky, BIOMES[to].sky];
	}

	/** Baixa os céus em volta de `x` (m, na cena), se mudaram, e libera os outros */
	private requestSkies(x: number): void {
		const { sky } = this;
		const [from, to] = (this.skies = this.skiesAt(x));
		if (!sky) return;
		sky.keep(this.skies);
		this.skyReady = this.tryLoad(
			"o céu",
			sky.load(from).then(() => true),
		);
		// o da frente só interessa quilômetros adiante
		if (to !== from) void this.skyReady.then(() => this.tryLoad("o céu", sky.load(to)));
	}

	/** Céu e sol do lugar em que o carro está */
	private showSky(x: number): void {
		const { sky, sun, blend } = this;
		if (!sky) return;
		const [from, to] = this.skiesAt(x);
		if (from !== this.skies[0] || to !== this.skies[1]) this.requestSkies(x);
		const { world } = this.track;
		const turned = world && from !== to ? world.biomes.at(x + world.origin.x, blend).t : 0;
		const [before, after] = world && from !== to ? [BIOMES[blend.from].sky, BIOMES[blend.to].sky] : [from, from];
		if (!sky.show(before, after, turned)) return;
		sun.color.setRGB(...SKIES[before].sun.color).lerp(this.sunTo.setRGB(...SKIES[after].sun.color), turned);
		sun.direction.set(...SKIES[before].sun.from).normalize();
		sun.intensity = THREE.MathUtils.lerp(SKIES[before].sun.intensity, SKIES[after].sun.intensity, turned);
		airLight.sun.copy(sun.color).multiplyScalar(sun.intensity * SCATTERED_SUN);
		airLight.sky.setRGB(...SKIES[before].air).lerp(this.airTo.setRGB(...SKIES[after].air), turned);
	}

	/** Sem céu não há luz ambiente, e as sombras ficariam pretas */
	private useFallbackLight(): void {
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
		this.scenery?.assets.dispose();
		this.removeBarrier();
		this.ground.dispose();

		this.sky?.dispose();
		this.sky = null;
		this.fallbackLight?.removeFromParent();
		this.fallbackLight = null;
		this.scene.environment = null;
	}
}
