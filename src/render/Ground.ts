import * as THREE from "three";
import { LANE_WIDTH, PAVED_EDGE } from "../data/world/roads";
import { RoadMeshData } from "../world/road/roadMesh";
import { StructureMeshData } from "../world/structures/structureMesh";
import type RoadWorld from "../world/RoadWorld";
import { TerrainMeshData } from "../world/terrain/terrainMesh";
import GroundTextures, { AsphaltSet } from "./GroundTextures";
import { HAZE_GLSL, horizon } from "./haze";
import { DrawOrder } from "./layers";
import MountainRange from "./MountainRange";
import { createMountainMaterial } from "./mountainMaterial";
import { withRoughReflection } from "./roughReflection";
import { createStructureMaterial } from "./structureMaterial";
import { createWireMaterial } from "./wireMaterial";
import { LAMP_GLSL, ROAD_LAMP_GLSL, tunnelUniforms } from "./tunnelLight";

/** Medidas do piso (m) */
export const GROUND = {
	size: 2000,
	/**
	 * Lado de cada quadrado da malha. A profundidade de triângulos quilométricos erra mais que os 6 mm entre o
	 * asfalto e as marcas de pneu, que sumiam conforme o ângulo da câmera.
	 */
	cell: 50,
	/**
	 * Lado do ladrilho dos asfaltos fotografados e do ruído de grande escala. Tudo se repete a cada 512 m, inclusive
	 * girado: na estrada sem fim, o zero do mundo anda esse tanto sem a textura se mover.
	 */
	tile: 2,
	macroTile: 64,
	/** Pista pintada ao longo de X: faixas de 3,75 m, tracejado de 4 m a cada 12 m */
	laneWidth: LANE_WIDTH,
	lanes: 3,
};

/** Parte da transição entre paisagens em que um solo vira o outro: a mesma da aderência, em `RoadWorld` */
const SOIL_TURN = [0.1, 0.6] as const;
/** Areia seca de duna (linear), e a distância entre as ondinhas dela (m): divide o passo com que o zero do mundo anda */
const SAND = { color: "vec3(0.47, 0.315, 0.17)", ripple: 0.4 };

/** Solo de uma paisagem; sem a foto, usa a do plano */
export interface Soil {
	readonly set: AsphaltSet | null;
	readonly tint: readonly [number, number, number];
	readonly bare: readonly [number, number, number];
	/** Fator sobre a cor do acostamento */
	readonly verge: readonly [number, number, number];
}

const float = (value: number) => value.toFixed(4);

export const PAINT_BAND = /* glsl */ `
	/** Cobertura (0–1) de uma faixa de meia-largura \`half_\` com borda filtrada pelo tamanho do pixel */
	float band(float distance_, float half_, float pixel) {
		float width = max(pixel, 0.004);
		return clamp((half_ - abs(distance_)) / width + 0.5, 0.0, 1.0) * min(1.0, 2.0 * half_ / width);
	}
`;

const PARS = /* glsl */ `
	varying vec3 vGroundPosition;
	uniform sampler2D roadColor;
	uniform sampler2D roadSurface;
	uniform sampler2D yardColor;
	uniform sampler2D yardSurface;
	uniform sampler2D macroMap;
	uniform vec2 soilRamp; // transição entre paisagens = x * soilRamp.x + soilRamp.y
	${HAZE_GLSL}
	#ifdef USE_TERRAIN
		uniform sampler2D soilColor;
		uniform sampler2D soilSurface;
		uniform vec3 soilTint;
		uniform vec3 soilBare;
		uniform sampler2D nextSoilColor;
		uniform sampler2D nextSoilSurface;
		uniform vec3 nextSoilTint;
		uniform vec3 nextSoilBare;
		varying float vSand; // areia de duna, 0 a 1
	#endif
	#ifdef USE_RELIEF
		varying vec3 vRelief; // normal da malha, no mundo
	#endif
	#ifdef USE_ROAD_GRID
		varying vec2 vRoad; // posição ao longo da via e distância ao eixo (m)
		varying vec4 vZone; // areia, zebra, desgaste e falta de luz do dia
		${LAMP_GLSL}
		${ROAD_LAMP_GLSL}
		uniform float roadLanes;
		uniform vec3 vergeTint;
		uniform vec3 nextVergeTint;
		#define LANES roadLanes
	#else
		const float LANES = ${float(GROUND.lanes)};
	#endif

	struct GroundSurface {
		vec3 albedo;
		vec3 normal;
		float roughness;
	};

	${PAINT_BAND}

	const mat2 TILE_TURN = mat2(0.3605, -0.9328, 0.9328, 0.3605);
	const vec2 TILE_TURN_REPEAT = vec2(80.0, 207.0) / 256.0; // a mesma volta, com ladrilhos 13% maiores

	/** Asfalto fotografado em duas orientações, misturadas por manchas para esconder o ladrilho; surface = inclinação (xy) e rugosidade (z) */
	void asphalt(
		sampler2D colorMap, sampler2D surfaceMap, vec2 uv, vec2 dx, vec2 dy, float blend, out vec3 color, out vec3 surface
	) {
		color = vec3(0.0);
		surface = vec3(0.0);
		if (blend < 1.0) {
			vec3 texel = textureGrad(surfaceMap, uv, dx, dy).xyz;
			color += (1.0 - blend) * textureGrad(colorMap, uv, dx, dy).rgb;
			surface += (1.0 - blend) * vec3(texel.xy * 2.0 - 1.0, texel.z);
		}
		if (blend > 0.0) {
			mat2 turn = mat2(TILE_TURN_REPEAT.x, -TILE_TURN_REPEAT.y, TILE_TURN_REPEAT.y, TILE_TURN_REPEAT.x);
			vec2 turned = turn * uv + 0.37;
			vec3 texel = textureGrad(surfaceMap, turned, turn * dx, turn * dy).xyz;
			color += blend * textureGrad(colorMap, turned, turn * dx, turn * dy).rgb;
			surface += blend * vec3((texel.xy * 2.0 - 1.0) * TILE_TURN, texel.z);
		}
	}

	/** Manchas largas do piso: dezenas e centenas de metros */
	void groundPatches(vec2 p, out vec4 macro, out vec4 wide) {
		macro = texture2D(macroMap, p / ${float(GROUND.macroTile)});
		wide = texture2D(macroMap, vec2(p.x - p.y, p.x + p.y) / 512.0);
	}

	uniform float tileSoft;

	/** Mistura das duas orientações; longe, onde a foto já é só a cor média, quase todo ponto lê uma só */
	float tileBlend(float patch_, vec2 pixel) {
		float soft = tileSoft * (1.0 - 0.9 * smoothstep(0.1, 0.5, max(pixel.x, pixel.y)));
		return smoothstep(0.5 - soft, 0.5 + soft, patch_);
	}

	/** p: posição no mundo (x, z); lane: ao longo da pista e distância ao eixo dela (m) */
	GroundSurface groundSurface(vec2 p, vec2 lane) {
		vec2 pixel = fwidth(lane);
		vec4 macro, wide;
		groundPatches(p, macro, wide);
		float blend = tileBlend(macro.g, pixel);

		// pista recapeada, mais escura que o asfalto em volta
		float laneOffset = lane.y / ${float(GROUND.laneWidth)} + 0.5 * LANES;
		float roadHalf = 0.5 * LANES * ${float(GROUND.laneWidth)};
		float edge = abs(lane.y) - roadHalf - ${float(PAVED_EDGE)} + 0.05 * (macro.a - 0.5);
		float road = 1.0 - smoothstep(-0.02, 0.02 + pixel.y, edge);
		float sand = 0.0;
		#ifdef USE_ROAD_GRID
			sand = smoothstep(0.3, 0.7, vZone.x + 0.7 * (macro.a - 0.5));
		#endif
		#ifndef USE_ROAD_GRID
			road = 0.0;
		#endif

		// o eixo v da imagem aponta para −Z
		vec2 uv = vec2(p.x, -p.y);
		vec2 dx = dFdx(uv);
		vec2 dy = dFdy(uv);
		vec3 roadAlbedo = vec3(0.0), yardAlbedo = vec3(0.0), roadRelief = vec3(0.0), yardRelief = vec3(0.0);
		const float s = 1.0 / ${float(GROUND.tile)};
		if (road > 0.0) {
			asphalt(roadColor, roadSurface, s * uv, s * dx, s * dy, blend, roadAlbedo, roadRelief);
		}
		if (road < 1.0 || sand > 0.0) {
			asphalt(yardColor, yardSurface, s * uv, s * dx, s * dy, blend, yardAlbedo, yardRelief);
		}

		#ifdef USE_ROAD_GRID
			yardAlbedo *= mix(vergeTint, nextVergeTint, clamp(p.x * soilRamp.x + soilRamp.y, 0.0, 1.0));
		#endif

		// a foto da pista é de asfalto novo (refletância ~1%); desbota até a faixa medida de asfalto em uso (3–5%)
		float age = mix(wide.r, macro.r, 0.4);
		vec3 albedo = mix(yardAlbedo * mix(0.75, 1.2, age), roadAlbedo * mix(2.4, 3.6, age), road);
		vec3 relief = mix(yardRelief, roadRelief, road);
		vec2 slope = 1.6 * relief.xy;
		float roughness = relief.z + 0.1 * (macro.b - 0.5);

		// trilho dos pneus: ligante polido e mais escuro no meio de cada metade da faixa
		float track = abs(abs(fract(laneOffset) - 0.5) * ${float(GROUND.laneWidth)} - 0.78);
		float wheelPath = road * (1.0 - smoothstep(0.12, 0.42, track)) * mix(0.4, 1.0, macro.g);
		albedo *= 1.0 - 0.2 * wheelPath;
		roughness -= 0.1 * wheelPath;

		// remendos e manchas de óleo
		float patch_ = smoothstep(0.7, 0.72 + 0.4 * pixel.x, macro.b * 0.6 + wide.b * 0.4);
		albedo *= 1.0 - 0.3 * patch_;
		float stain = smoothstep(0.62, 0.8, macro.r) * road * (1.0 - smoothstep(0.1, 0.9, abs(fract(laneOffset) - 0.5) * 4.0));
		albedo *= 1.0 - 0.35 * stain;
		roughness -= 0.16 * stain;

		// emendas seladas com betume
		float seam = band(edge, 0.03, pixel.y);
		#ifndef USE_ROAD_GRID
			seam = 0.0;
		#endif
		albedo = mix(albedo, vec3(0.012), 0.85 * seam);
		roughness = mix(roughness, 0.45, 0.85 * seam);

		// pintura: bordas contínuas e divisórias tracejadas, gasta sobre as pedras altas
		float line = abs(fract(laneOffset + 0.5) - 0.5) * ${float(GROUND.laneWidth)};
		float index = floor(laneOffset + 0.5);
		float inside = step(-0.5, index) * step(index, LANES + 0.5);
		float border = step(index, 0.5) + step(LANES - 0.5, index);
		float dash = band(mod(lane.x, 12.0) - 6.0, 2.0, pixel.x);
		float paint = inside * band(line, 0.065, pixel.y) * max(min(border, 1.0), dash);
		#ifndef USE_ROAD_GRID
			paint = 0.0;
		#endif
		float wear = smoothstep(0.25, 0.75, macro.a * 0.55 + macro.g * 0.45);
		paint *= mix(1.0, smoothstep(0.1, 0.5, 0.85 - 0.6 * wear + 3.0 * (roadAlbedo.r - 0.014)), 0.8);
		albedo = mix(albedo, vec3(0.46, 0.45, 0.42) * mix(0.75, 1.0, macro.r), paint);
		roughness = mix(roughness, 0.55, paint);
		slope *= 1.0 - 0.55 * paint;

		#ifdef USE_ROAD_GRID
			// asfalto gasto: desbotado e áspero
			albedo = mix(albedo, albedo * 1.35 + 0.012, vZone.z * road * smoothstep(0.35, 0.6, macro.g));
			roughness += 0.12 * vZone.z * road;
			// zebra
			float kerb = step(0.5, vZone.y) * band(abs(lane.y) - 5.6, 0.6, pixel.y);
			float stripe = band(mod(lane.x, 3.0) - 1.5, 0.75, pixel.x);
			albedo = mix(albedo, mix(vec3(0.42, 0.41, 0.38), vec3(0.3, 0.022, 0.016), stripe) * mix(0.7, 1.0, macro.r), kerb);
			roughness = mix(roughness, 0.6, kerb);
			// areia espalhada por cima de tudo
			albedo = mix(albedo, vec3(0.36, 0.265, 0.15) * mix(0.8, 1.15, macro.g) * (0.6 + 2.0 * yardAlbedo.r), sand);
			roughness = mix(roughness, 0.95, sand);
			slope = mix(slope, 1.6 * yardRelief.xy, sand);
		#endif

		GroundSurface surface;
		surface.albedo = albedo;
		vec3 relief_ = vec3(0.0, 1.0, 0.0);
		#ifdef USE_RELIEF
			relief_ = normalize(vRelief);
		#endif
		surface.normal = normalize(relief_ + vec3(slope.x, 0.0, -slope.y));
		// longe, a normal média é lisa mas a brita continua áspera
		surface.roughness = clamp(roughness + 0.12 * smoothstep(0.01, 0.12, max(pixel.x, pixel.y)), 0.3, 1.0);
		return surface;
	}

	#ifdef USE_TERRAIN
	/** Solo fotografado da paisagem, que vira o da seguinte em manchas; nos barrancos, terra nua */
	GroundSurface terrainSurface(vec2 p) {
		vec4 macro, wide;
		groundPatches(p, macro, wide);
		vec2 uv = vec2(p.x, -p.y) / ${float(GROUND.tile)};
		vec2 dx = dFdx(uv);
		vec2 dy = dFdy(uv);
		float blend = tileBlend(macro.g, fwidth(p));
		float turned = smoothstep(${float(SOIL_TURN[0])}, ${float(SOIL_TURN[1])}, p.x * soilRamp.x + soilRamp.y);
		float patch_ = mix(macro.b, wide.g, 0.6);
		float next = smoothstep(patch_ - 0.15, patch_ + 0.15, 1.3 * turned - 0.15);

		vec3 color = vec3(0.0), relief = vec3(0.0), bare = mix(soilBare, nextSoilBare, next);
		if (next < 1.0) {
			vec3 a, b;
			asphalt(soilColor, soilSurface, uv, dx, dy, blend, a, b);
			color += (1.0 - next) * soilTint * a;
			relief += (1.0 - next) * b;
		}
		if (next > 0.0) {
			vec3 a, b;
			asphalt(nextSoilColor, nextSoilSurface, uv, dx, dy, blend, a, b);
			color += next * nextSoilTint * a;
			relief += next * b;
		}

		vec3 up = normalize(vRelief);
		float steep = smoothstep(0.06, 0.16, 1.0 - up.y + 0.05 * (macro.a - 0.5));
		vec3 albedo = mix(color, bare * (0.45 + 2.2 * luminance(color)), steep);
		albedo *= mix(0.78, 1.15, macro.r) * mix(0.85, 1.1, wide.b);
		vec3 slope = 2.0 * vec3(relief.x, 0.0, -relief.y);

		if (vSand > 0.0) {
			// areia solta: lisa e dourada, com as ondinhas que o vento deixa; longe, elas somem na cor média
			float sand = smoothstep(0.1, 0.6, vSand + 0.35 * (macro.b - 0.5));
			vec2 wind = vec2(0.8, 0.6);
			float ripple = 6.2832 * (dot(p, wind) + 0.9 * macro.g + 0.5 * macro.a) / ${float(SAND.ripple)};
			float seen = 1.0 - smoothstep(0.08, 0.3, max(fwidth(p.x), fwidth(p.y)));
			vec3 grains = ${SAND.color} * mix(0.88, 1.1, macro.r) * mix(0.92, 1.06, wide.g) * (0.85 + 0.5 * luminance(color));
			grains *= 1.0 + 0.07 * seen * sin(ripple + 0.9);
			albedo = mix(albedo, grains, sand);
			slope = mix(slope, 0.35 * slope + seen * 0.2 * cos(ripple) * vec3(wind.x, 0.0, wind.y), sand);
		}

		GroundSurface surface;
		surface.albedo = albedo;
		surface.normal = normalize(up + slope);
		surface.roughness = 0.95;
		return surface;
	}
	#endif

`;

/**
 * Piso visual: asfalto PBR e fusão com o horizonte do céu.
 * Tudo é avaliado no fragmento, no plano e nas malhas de vias com relevo. Dono do plano, dos materiais e das texturas.
 */
export default class Ground {
	readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;

	/** Uma malha de cada material */
	readonly samples = new THREE.Group();

	private readonly roadMaterial: THREE.MeshStandardMaterial;
	private readonly terrainMaterial: THREE.MeshStandardMaterial;
	private readonly structureMaterial: THREE.MeshStandardMaterial;
	private readonly wireMaterial = createWireMaterial();
	private readonly mountainMaterial: THREE.ShaderMaterial;
	private textures: GroundTextures | null = null;
	/** Distância em que um desvio de 1 m no relevo ocupa meio pixel numa tela de 1080 linhas (m) */
	seenFrom = 2000;
	/** Cascalho do acostamento das vias; sem ele, a foto do plano */
	private verge: AsphaltSet | null = null;
	private concrete: AsphaltSet | null = null;
	private soils: readonly [Soil, Soil] | null = null;
	private readonly uniforms = {
		roadColor: { value: null as THREE.Texture | null },
		roadSurface: { value: null as THREE.Texture | null },
		yardColor: { value: null as THREE.Texture | null },
		yardSurface: { value: null as THREE.Texture | null },
		macroMap: { value: null as THREE.Texture | null },
		horizonMap: horizon,
		soilColor: { value: null as THREE.Texture | null },
		soilSurface: { value: null as THREE.Texture | null },
		soilTint: { value: new THREE.Vector3(1, 1, 1) },
		soilBare: { value: new THREE.Vector3() },
		nextSoilColor: { value: null as THREE.Texture | null },
		nextSoilSurface: { value: null as THREE.Texture | null },
		nextSoilTint: { value: new THREE.Vector3(1, 1, 1) },
		nextSoilBare: { value: new THREE.Vector3() },
		concreteColor: { value: null as THREE.Texture | null },
		concreteSurface: { value: null as THREE.Texture | null },
		soilRamp: { value: new THREE.Vector2() },
		vergeTint: { value: new THREE.Vector3(1, 1, 1) },
		nextVergeTint: { value: new THREE.Vector3(1, 1, 1) },
		/** Faixas pintadas nas vias */
		roadLanes: { value: 2 },
		/** Largura da mistura entre as duas orientações da foto; dentro dela, cada ponto lê as duas */
		tileSoft: { value: 0.15 },
	};
	/** As vias têm acostamento próprio */
	private readonly roadUniforms = {
		...this.uniforms,
		yardColor: { value: null as THREE.Texture | null },
		yardSurface: { value: null as THREE.Texture | null },
		tunnelLamps: tunnelUniforms.tunnelLamps,
		tunnelRoad: tunnelUniforms.tunnelRoad,
		tunnelCar: tunnelUniforms.tunnelCar,
		tunnelCarSize: tunnelUniforms.tunnelCarSize,
	};

	constructor() {
		const cells = GROUND.size / GROUND.cell;
		this.mesh = new THREE.Mesh(
			new THREE.PlaneGeometry(GROUND.size, GROUND.size, cells, cells),
			this.createMaterial(),
		);
		this.mesh.name = "ground";
		this.mesh.rotation.x = -Math.PI / 2;
		this.mesh.receiveShadow = true;
		this.mesh.renderOrder = DrawOrder.GROUND;
		this.roadMaterial = this.createMaterial("USE_RELIEF", "USE_ROAD_GRID");
		this.roadMaterial.onBeforeCompile = (shader) => this.patchShader(shader, this.roadUniforms);
		this.terrainMaterial = this.createMaterial("USE_RELIEF", "USE_TERRAIN");
		this.terrainMaterial.onBeforeCompile = (shader) => {
			this.patchShader(shader);
			shader.fragmentShader = withRoughReflection(shader.fragmentShader);
		};
		this.structureMaterial = createStructureMaterial(this.uniforms);
		this.mountainMaterial = createMountainMaterial(this.uniforms.macroMap);
		for (const material of [
			this.roadMaterial,
			this.terrainMaterial,
			this.structureMaterial,
			this.wireMaterial,
			this.mountainMaterial,
		])
			this.samples.add(new THREE.Mesh(this.mesh.geometry, material));
	}

	/** Mostra o plano de asfalto, que fica no lugar da garagem se a sala não vier */
	showPlane(): void {
		this.mesh.visible = true;
	}

	/** @param roadLanes faixas pintadas nas vias que `createRoad` montar */
	hidePlane(roadLanes = 2): void {
		this.mesh.visible = false;
		this.uniforms.roadLanes.value = roadLanes;
	}

	/** Para o celular: menos pontos do chão leem a foto nas duas orientações, e o relevo se simplifica mais perto */
	lighten(): void {
		this.seenFrom = 800;
		this.uniforms.tileSoft.value = 0.05;
	}

	private createMaterial(...defines: string[]): THREE.MeshStandardMaterial {
		// cor provisória, até as texturas chegarem
		const material = new THREE.MeshStandardMaterial({ name: "ground", color: 0x2b2a29, roughness: 0.9 });
		material.onBeforeCompile = (shader) => this.patchShader(shader);
		material.customProgramCacheKey = () => "ground";
		material.defines = { ...material.defines, ...Object.fromEntries(defines.map((name) => [name, ""])) };
		return material;
	}

	/** Malha de uma via com relevo; a geometria é de quem pediu, o material não */
	createRoad(data: RoadMeshData): THREE.Mesh {
		const geometry = new THREE.BufferGeometry();
		geometry.setAttribute("position", new THREE.BufferAttribute(data.positions, 3));
		geometry.setAttribute("roadCoord", new THREE.BufferAttribute(data.roadCoords, 2));
		geometry.setAttribute("roadZone", new THREE.BufferAttribute(data.zones, 4));
		geometry.setIndex(new THREE.BufferAttribute(data.indices, 1));
		geometry.computeVertexNormals();
		const road = new THREE.Mesh(geometry, this.roadMaterial);
		road.name = "road";
		road.receiveShadow = true;
		road.renderOrder = DrawOrder.GROUND;
		return road;
	}

	/** Pedaço do terreno; a geometria é de quem pediu, o material não */
	createTerrain(data: TerrainMeshData): THREE.Mesh {
		const geometry = new THREE.BufferGeometry();
		geometry.setAttribute("position", new THREE.BufferAttribute(data.positions, 3));
		geometry.setAttribute("normal", new THREE.BufferAttribute(data.normals, 3));
		// sem o atributo, o shader lê zero
		if (data.sand) geometry.setAttribute("sand", new THREE.BufferAttribute(data.sand, 1, true));
		geometry.setIndex(new THREE.BufferAttribute(data.indices, 1));
		const terrain = new THREE.Mesh(geometry, this.terrainMaterial);
		terrain.name = "terrain";
		terrain.receiveShadow = true;
		terrain.renderOrder = DrawOrder.GROUND;
		return terrain;
	}

	/** Serras no horizonte de uma estrada; a malha é de quem pediu, o material não */
	createMountains(world: RoadWorld): MountainRange {
		return new MountainRange(world, this.mountainMaterial);
	}

	/** Pontes, túneis e guarda-corpos de um trecho da via; a geometria é de quem pediu, o material não */
	createStructure(data: StructureMeshData): THREE.Mesh {
		const geometry = new THREE.BufferGeometry();
		geometry.setAttribute("position", new THREE.BufferAttribute(data.positions, 3));
		geometry.setAttribute("normal", new THREE.BufferAttribute(data.normals, 3));
		geometry.setAttribute("structureCoord", new THREE.BufferAttribute(data.coords, 2));
		geometry.setAttribute("structureSection", new THREE.BufferAttribute(data.sections, 4));
		geometry.setAttribute("structureTrait", new THREE.BufferAttribute(data.traits, 3));
		geometry.setIndex(new THREE.BufferAttribute(data.indices, 1));
		const structure = new THREE.Mesh(geometry, this.structureMaterial);
		structure.name = "structure";
		structure.castShadow = true;
		structure.receiveShadow = true;
		return structure;
	}

	/** Fios entre os postes: pares de pontos (m); a geometria é de quem pediu, o material não */
	createWires(points: Float32Array): THREE.LineSegments {
		const geometry = new THREE.BufferGeometry();
		geometry.setAttribute("position", new THREE.BufferAttribute(points, 3));
		const wires = new THREE.LineSegments(geometry, this.wireMaterial);
		wires.name = "wires";
		const size = new THREE.Vector2();
		wires.onBeforeRender = (renderer) => {
			this.wireMaterial.uniforms.screenHeight.value = renderer.getDrawingBufferSize(size).y;
		};
		return wires;
	}

	/** Passa a usar estas texturas; o piso vira dono delas */
	setTextures(textures: GroundTextures): void {
		this.textures?.dispose();
		this.textures = textures;
		this.uniforms.roadColor.value = textures.road.color;
		this.uniforms.roadSurface.value = textures.road.surface;
		this.uniforms.yardColor.value = textures.yard.color;
		this.uniforms.yardSurface.value = textures.yard.surface;
		this.uniforms.macroMap.value = textures.macro.texture;
		this.define("USE_ASPHALT", true);
		this.applySoils();
	}

	/**
	 * Solos em volta do carro e acostamento das vias; as texturas são de quem chama, e `null` volta às do plano
	 * @param soils o da paisagem de trás e o da frente
	 * @param verge acostamento das vias
	 * @param concrete pontes e túneis
	 */
	setSoils(soils: readonly [Soil, Soil] | null, verge: AsphaltSet | null, concrete: AsphaltSet | null): void {
		this.soils = soils;
		this.verge = verge;
		this.concrete = concrete;
		this.applySoils();
	}

	/** Onde um solo vira o outro: o quanto já virou é `x * slope + offset`, com x na cena (m) */
	setSoilRamp(slope: number, offset: number): void {
		this.uniforms.soilRamp.value.set(slope, offset);
	}

	private applySoils(): void {
		const { uniforms, roadUniforms, textures, soils } = this;
		const yard = textures?.yard ?? null;
		const verge = this.verge ?? yard;
		roadUniforms.yardColor.value = verge?.color ?? null;
		roadUniforms.yardSurface.value = verge?.surface ?? null;
		const concrete = this.concrete ?? yard;
		uniforms.concreteColor.value = concrete?.color ?? null;
		uniforms.concreteSurface.value = concrete?.surface ?? null;
		const [soil, next] = soils ?? [null, null];
		const set = soil?.set ?? next?.set ?? yard;
		const nextSet = next?.set ?? set;
		uniforms.soilColor.value = set?.color ?? null;
		uniforms.soilSurface.value = set?.surface ?? null;
		uniforms.nextSoilColor.value = nextSet?.color ?? null;
		uniforms.nextSoilSurface.value = nextSet?.surface ?? null;
		if (!soil || !next) {
			uniforms.vergeTint.value.setScalar(1);
			uniforms.nextVergeTint.value.setScalar(1);
			return;
		}
		uniforms.vergeTint.value.fromArray(soil.verge);
		uniforms.nextVergeTint.value.fromArray(next.verge);
		uniforms.soilTint.value.fromArray(soil.tint);
		uniforms.soilBare.value.fromArray(soil.bare);
		uniforms.nextSoilTint.value.fromArray(next.tint);
		uniforms.nextSoilBare.value.fromArray(next.bare);
	}

	/** Compila já na forma final, antes de as texturas chegarem; `setTextures` só preenche */
	expectTextures(): void {
		this.define("USE_ASPHALT", true);
	}

	/** Os arquivos não vieram: volta ao shader de cor lisa */
	giveUpTextures(): void {
		this.define("USE_ASPHALT", false);
	}

	private define(name: string, enabled: boolean): void {
		const { mesh, roadMaterial, terrainMaterial, structureMaterial } = this;
		for (const material of [mesh.material, roadMaterial, terrainMaterial, structureMaterial]) {
			if (enabled === name in (material.defines ?? {})) continue;
			const { [name]: _removed, ...others } = material.defines ?? {};
			material.defines = enabled ? { ...others, [name]: "" } : others;
			material.needsUpdate = true;
		}
	}

	private patchShader(shader: THREE.WebGLProgramParametersWithUniforms, uniforms = this.uniforms): void {
		Object.assign(shader.uniforms, uniforms);
		shader.vertexShader = shader.vertexShader
			.replace(
				"#include <common>",
				/* glsl */ `
				#include <common>
				varying vec3 vGroundPosition;
				#ifdef USE_RELIEF
					varying vec3 vRelief;
				#endif
				#ifdef USE_TERRAIN
					attribute float sand;
					varying float vSand;
				#endif
				#ifdef USE_ROAD_GRID
					attribute vec2 roadCoord;
					attribute vec4 roadZone;
					varying vec2 vRoad;
					varying vec4 vZone;
				#endif
				`,
			)
			.replace(
				"#include <begin_vertex>",
				/* glsl */ `
				#include <begin_vertex>
				vGroundPosition = (modelMatrix * vec4(position, 1.0)).xyz;
				#ifdef USE_RELIEF
					vRelief = normal;
				#endif
				#ifdef USE_TERRAIN
					vSand = sand;
				#endif
				#ifdef USE_ROAD_GRID
					vRoad = roadCoord;
					vZone = roadZone;
				#endif
				`,
			);
		shader.fragmentShader = shader.fragmentShader
			.replace("#include <common>", `#include <common>\n${PARS}`)
			.replace(
				"#include <color_fragment>",
				/* glsl */ `
				#ifdef USE_ASPHALT
					#ifdef USE_ROAD_GRID
						GroundSurface ground = groundSurface(vGroundPosition.xz, vRoad);
					#elif defined(USE_TERRAIN)
						GroundSurface ground = terrainSurface(vGroundPosition.xz);
					#else
						GroundSurface ground = groundSurface(vGroundPosition.xz, vGroundPosition.xz);
					#endif
					diffuseColor.rgb = ground.albedo;
				#endif
				`,
			)
			.replace(
				"#include <roughnessmap_fragment>",
				/* glsl */ `
				float roughnessFactor = roughness;
				#ifdef USE_ASPHALT
					roughnessFactor = ground.roughness;
				#endif
				`,
			)
			.replace(
				"#include <normal_fragment_maps>",
				/* glsl */ `
				#ifdef USE_ASPHALT
					normal = normalize((viewMatrix * vec4(ground.normal, 0.0)).xyz);
				#endif
				`,
			)
			.replace(
				"#include <lights_fragment_end>",
				/* glsl */ `
				#include <lights_fragment_end>
				#ifdef USE_ROAD_GRID
					if (vZone.w > 0.0) {
						float open;
						float lamps = roadLamps(vec3(vRoad.x, 0.0, vRoad.y), vGroundPosition.xz, open);
						shelterLight(reflectedLight, material.diffuseColor, vZone.w, lamps, open);
					}
				#endif
				`,
			)
			.replace(
				"#include <opaque_fragment>",
				/* glsl */ `
				#include <opaque_fragment>
				gl_FragColor.rgb = haze(gl_FragColor.rgb, vGroundPosition);
				`,
			);
	}

	dispose(): void {
		this.mesh.removeFromParent();
		this.mesh.geometry.dispose();
		this.mesh.material.dispose();
		this.roadMaterial.dispose();
		this.terrainMaterial.dispose();
		this.structureMaterial.dispose();
		this.wireMaterial.dispose();
		this.mountainMaterial.dispose();
		this.textures?.dispose();
		this.textures = null;
	}
}
