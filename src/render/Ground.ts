import * as THREE from "three";
import { RoadMeshData } from "../world/road/roadMesh";
import GroundTextures from "./GroundTextures";

/** Medidas do piso (m) */
export const GROUND = {
	size: 2000,
	/**
	 * Lado de cada quadrado da malha. A profundidade de triângulos quilométricos erra mais que os 6 mm entre o
	 * asfalto e as marcas de pneu, que sumiam conforme o ângulo da câmera.
	 */
	cell: 50,
	/** Lado do ladrilho de cada asfalto fotografado e do ruído de grande escala */
	roadTile: 2,
	yardTile: 2.1,
	macroTile: 57,
	/** Pista pintada ao longo de X: faixas de 3,75 m, tracejado de 4 m a cada 12 m */
	laneWidth: 3.75,
	lanes: 3,
	/** Faixas de uma via da grade */
	roadLanes: 2,
	/** Distância em que o piso começa e termina de se fundir ao horizonte do céu */
	horizonStart: 60,
	horizonEnd: 700,
};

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
	uniform float runway;
	#ifdef USE_SKY
		uniform sampler2D horizonMap;
	#endif
	#ifdef USE_ROAD_GRID
		varying vec2 vRoad; // posição ao longo da via e distância ao eixo (m)
		varying vec3 vZone; // areia, zebra, desgaste
		varying vec3 vRelief; // normal da malha, no mundo
		const float LANES = ${float(GROUND.roadLanes)};
	#else
		const float LANES = ${float(GROUND.lanes)};
	#endif

	struct GroundSurface {
		vec3 albedo;
		vec3 normal;
		float roughness;
	};

	${PAINT_BAND}

	const mat2 TILE_TURN = mat2(0.36, -0.93, 0.93, 0.36);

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
			mat2 turn = 0.87 * TILE_TURN;
			vec2 turned = turn * uv + 0.37;
			vec3 texel = textureGrad(surfaceMap, turned, turn * dx, turn * dy).xyz;
			color += blend * textureGrad(colorMap, turned, turn * dx, turn * dy).rgb;
			surface += blend * vec3((texel.xy * 2.0 - 1.0) * TILE_TURN, texel.z);
		}
	}

	/** p: posição no mundo (x, z); lane: ao longo da pista e distância ao eixo dela (m) */
	GroundSurface groundSurface(vec2 p, vec2 lane) {
		vec2 pixel = fwidth(lane);
		vec4 macro = texture2D(macroMap, p / ${float(GROUND.macroTile)});
		vec4 wide = texture2D(macroMap, mat2(0.8, 0.6, -0.6, 0.8) * p / ${float(GROUND.macroTile * 7.3)});
		float blend = smoothstep(0.35, 0.65, macro.g);

		// pista recapeada, mais escura que o pátio em volta
		float laneOffset = lane.y / ${float(GROUND.laneWidth)} + 0.5 * LANES;
		float roadHalf = 0.5 * LANES * ${float(GROUND.laneWidth)};
		float edge = abs(lane.y) - roadHalf - 1.1 + 0.05 * (macro.a - 0.5);
		float road = 1.0 - smoothstep(-0.02, 0.02 + pixel.y, edge);
		float sand = 0.0;
		#ifdef USE_ROAD_GRID
			sand = smoothstep(0.3, 0.7, vZone.x + 0.7 * (macro.a - 0.5));
		#endif
		#ifndef USE_ROAD_GRID
			road *= runway;
		#endif

		// o eixo v da imagem aponta para −Z
		vec2 uv = vec2(p.x, -p.y);
		vec2 dx = dFdx(uv);
		vec2 dy = dFdy(uv);
		vec3 roadAlbedo = vec3(0.0), yardAlbedo = vec3(0.0), roadRelief = vec3(0.0), yardRelief = vec3(0.0);
		if (road > 0.0) {
			const float s = 1.0 / ${float(GROUND.roadTile)};
			asphalt(roadColor, roadSurface, s * uv, s * dx, s * dy, blend, roadAlbedo, roadRelief);
		}
		if (road < 1.0 || sand > 0.0) {
			const float s = 1.0 / ${float(GROUND.yardTile)};
			asphalt(yardColor, yardSurface, s * uv, s * dx, s * dy, blend, yardAlbedo, yardRelief);
		}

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
			seam *= runway;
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
			paint *= runway;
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

		GroundSurface s;
		s.albedo = albedo;
		vec3 relief_ = vec3(0.0, 1.0, 0.0);
		#ifdef USE_ROAD_GRID
			relief_ = normalize(vRelief);
		#endif
		s.normal = normalize(relief_ + vec3(slope.x, 0.0, -slope.y));
		// longe, a normal média é lisa mas a brita continua áspera
		s.roughness = clamp(roughness + 0.12 * smoothstep(0.01, 0.12, max(pixel.x, pixel.y)), 0.3, 1.0);
		return s;
	}

`;

/**
 * Piso visual: asfalto PBR com pista pintada e fusão com o horizonte do céu.
 * Tudo é avaliado no fragmento, no plano e nas malhas de vias com relevo. Dono do plano, dos materiais e das texturas.
 */
export default class Ground {
	readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;

	/** Uma malha de cada material */
	readonly samples = new THREE.Group();

	private readonly roadMaterial: THREE.MeshStandardMaterial;
	private textures: GroundTextures | null = null;
	private horizon: THREE.WebGLRenderTarget | null = null;
	private readonly uniforms = {
		roadColor: { value: null as THREE.Texture | null },
		roadSurface: { value: null as THREE.Texture | null },
		yardColor: { value: null as THREE.Texture | null },
		yardSurface: { value: null as THREE.Texture | null },
		macroMap: { value: null as THREE.Texture | null },
		horizonMap: { value: null as THREE.Texture | null },
		/** Pista pintada no plano (0 ou 1) */
		runway: { value: 1 },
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
		this.roadMaterial = this.createMaterial();
		this.roadMaterial.defines = { ...this.roadMaterial.defines, USE_ROAD_GRID: "" };
		this.samples.add(new THREE.Mesh(this.mesh.geometry, this.roadMaterial));
	}

	/** Mostra o plano, com ou sem a pista pintada */
	showPlane(runway: boolean): void {
		this.uniforms.runway.value = runway ? 1 : 0;
	}

	private createMaterial(): THREE.MeshStandardMaterial {
		// cor provisória, até as texturas chegarem
		const material = new THREE.MeshStandardMaterial({ name: "ground", color: 0x2b2a29, roughness: 0.9 });
		material.onBeforeCompile = (shader) => this.patchShader(shader);
		material.customProgramCacheKey = () => "ground";
		return material;
	}

	/** Malha de uma via com relevo; a geometria é de quem pediu, o material não */
	createRoad(data: RoadMeshData): THREE.Mesh {
		const geometry = new THREE.BufferGeometry();
		geometry.setAttribute("position", new THREE.BufferAttribute(data.positions, 3));
		geometry.setAttribute("roadCoord", new THREE.BufferAttribute(data.roadCoords, 2));
		geometry.setAttribute("roadZone", new THREE.BufferAttribute(data.zones, 3));
		geometry.setIndex(new THREE.BufferAttribute(data.indices, 1));
		geometry.computeVertexNormals();
		const road = new THREE.Mesh(geometry, this.roadMaterial);
		road.name = "road";
		road.receiveShadow = true;
		return road;
	}

	/** Passa a usar estas texturas; o piso vira dono delas */
	setTextures(textures: GroundTextures): void {
		this.textures = textures;
		this.uniforms.roadColor.value = textures.road.color;
		this.uniforms.roadSurface.value = textures.road.surface;
		this.uniforms.yardColor.value = textures.yard.color;
		this.uniforms.yardSurface.value = textures.yard.surface;
		this.uniforms.macroMap.value = textures.macro.texture;
		this.define("USE_ASPHALT", true);
	}

	/** Compila já na forma final, antes de as texturas chegarem; `setTextures` e `setHorizon` só preenchem */
	expectAll(): void {
		this.define("USE_ASPHALT", true);
		this.define("USE_SKY", true);
	}

	/** O arquivo não veio: volta ao shader sem essa parte */
	giveUp(part: "asphalt" | "sky"): void {
		this.define(part === "sky" ? "USE_SKY" : "USE_ASPHALT", false);
	}

	private define(name: string, enabled: boolean): void {
		for (const material of [this.mesh.material, this.roadMaterial]) {
			if (enabled === name in (material.defines ?? {})) continue;
			const { [name]: _removed, ...others } = material.defines ?? {};
			material.defines = enabled ? { ...others, [name]: "" } : others;
			material.needsUpdate = true;
		}
	}

	/** Passa a fundir o piso distante com este céu desfocado (equiretangular linear); o piso vira dono dele */
	setHorizon(horizon: THREE.WebGLRenderTarget): void {
		this.horizon = horizon;
		this.uniforms.horizonMap.value = horizon.texture;
		this.define("USE_SKY", true);
	}

	private patchShader(shader: THREE.WebGLProgramParametersWithUniforms): void {
		Object.assign(shader.uniforms, this.uniforms);
		shader.vertexShader = shader.vertexShader
			.replace(
				"#include <common>",
				/* glsl */ `
				#include <common>
				varying vec3 vGroundPosition;
				#ifdef USE_ROAD_GRID
					attribute vec2 roadCoord;
					attribute vec3 roadZone;
					varying vec2 vRoad;
					varying vec3 vZone;
					varying vec3 vRelief;
				#endif
				`,
			)
			.replace(
				"#include <begin_vertex>",
				/* glsl */ `
				#include <begin_vertex>
				vGroundPosition = (modelMatrix * vec4(position, 1.0)).xyz;
				#ifdef USE_ROAD_GRID
					vRoad = roadCoord;
					vZone = roadZone;
					vRelief = normal;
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
				"#include <opaque_fragment>",
				/* glsl */ `
				#include <opaque_fragment>
				#ifdef USE_SKY
				{
					vec3 toGround = vGroundPosition - cameraPosition;
					vec3 horizon = textureLod(horizonMap, equirectUv(normalize(toGround)), 0.0).rgb;
					float distance_ = length(toGround);
					float haze = smoothstep(${float(Math.log(GROUND.horizonStart))}, ${float(Math.log(GROUND.horizonEnd))}, log(distance_));
					gl_FragColor.rgb = mix(gl_FragColor.rgb, horizon, haze);
				}
				#endif
				`,
			);
	}

	dispose(): void {
		this.mesh.removeFromParent();
		this.mesh.geometry.dispose();
		this.mesh.material.dispose();
		this.roadMaterial.dispose();
		this.textures?.dispose();
		this.textures = null;
		this.horizon?.dispose();
		this.horizon = null;
	}
}
