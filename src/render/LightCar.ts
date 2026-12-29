import * as THREE from "three";
import ModelLoader from "../loaders/ModelLoader";
import { VehicleDefinition } from "../data/vehicles";
import { NIGHT_LAYER } from "./layers";

export interface LightCarModels {
	body: THREE.Object3D;
	wheels: THREE.Object3D[];
}

const EDGE_MATERIAL = "light_edges";

/** Varredura: o que está à frente do plano já foi revelado; perto dele, o carro de luz brilha */
const SCAN = /* glsl */ `
	uniform vec4 scanPlane;
	varying vec3 vWorld;

	vec3 scanGlow(float falloff) {
		float ahead = dot(vWorld, scanPlane.xyz) + scanPlane.w;
		if (ahead > 0.0) discard;
		return vec3(1.0, 0.62, 0.3) * 9.0 * exp(falloff * ahead);
	}
`;
/**
 * Aproxima o ponto da câmera sobre o próprio raio: não muda onde ele aparece, só quem fica na frente. O casco,
 * simplificado, cobre assim o modelo completo, e as linhas ficam à frente do casco.
 */
const TOWARDS_CAMERA = /* glsl */ `
	vec4 towardsCamera(vec4 view, float meters) {
		return vec4(view.xyz * max(0.2, 1.0 - meters / length(view.xyz)), 1.0);
	}
`;
/** Sem varredura: todo o carro fica atrás do plano */
const SCAN_OFF = -1e6;

/**
 * Carro de luz: os vincos do modelo real como linhas, sobre um casco escuro que esconde as de trás.
 * Ocupa o lugar do veículo enquanto o modelo completo carrega. Os arquivos (`<modelo>.light.glb`, gerados por
 * tools/assets) e os dois materiais ficam em memória para as próximas trocas.
 */
export default class LightCar {
	private readonly scanPlane = { value: new THREE.Vector4(0, 0, 0, SCAN_OFF) };

	readonly edgeMaterial = new THREE.ShaderMaterial({
		name: EDGE_MATERIAL,
		uniforms: { scanPlane: this.scanPlane, radiance: { value: new THREE.Color(1, 0.8, 0.58).multiplyScalar(1.3) } },
		vertexShader: /* glsl */ `
			${TOWARDS_CAMERA}
			varying vec3 vWorld;
			void main() {
				vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
				gl_Position = projectionMatrix * towardsCamera(modelViewMatrix * vec4(position, 1.0), 0.12);
			}
		`,
		fragmentShader: /* glsl */ `
			${SCAN}
			uniform vec3 radiance;
			void main() {
				gl_FragColor = vec4(radiance + scanGlow(5.0), 1.0);
				#include <tonemapping_fragment>
				#include <colorspace_fragment>
			}
		`,
	});

	readonly shellMaterial = new THREE.ShaderMaterial({
		name: "light_shell",
		uniforms: { scanPlane: this.scanPlane, rim: { value: new THREE.Color(0.16, 0.2, 0.3) } },
		vertexShader: /* glsl */ `
			varying vec3 vView;
			varying vec3 vNormal;
			${TOWARDS_CAMERA}
			varying vec3 vWorld;
			void main() {
				vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
				vec4 view = modelViewMatrix * vec4(position, 1.0);
				vView = view.xyz;
				vNormal = normalMatrix * normal;
				gl_Position = projectionMatrix * towardsCamera(view, 0.08);
			}
		`,
		fragmentShader: /* glsl */ `
			${SCAN}
			uniform vec3 rim;
			varying vec3 vView;
			varying vec3 vNormal;
			void main() {
				float facing = abs(dot(normalize(vNormal), normalize(vView)));
				gl_FragColor = vec4(vec3(0.004, 0.005, 0.008) + rim * pow(1.0 - facing, 4.0) + scanGlow(14.0), 1.0);
				#include <tonemapping_fragment>
				#include <colorspace_fragment>
			}
		`,
	});

	private readonly cars = new Map<string, Promise<LightCarModels | null>>();

	constructor(private readonly loader: ModelLoader = new ModelLoader()) {}

	get materials(): THREE.Material[] {
		return [this.edgeMaterial, this.shellMaterial];
	}

	/** Chassi e rodas do veículo; null se o arquivo falhar (o jogo segue sem o carro de luz) */
	load(definition: VehicleDefinition): Promise<LightCarModels | null> {
		const { modelPath } = definition.body;
		const cached = this.cars.get(modelPath) ?? this.create(definition);
		this.cars.set(modelPath, cached);
		return cached;
	}

	/**
	 * Revela o que está por baixo, da frente para a traseira.
	 * @param front distância do centro do carro até a varredura, positiva à frente (m); null desliga
	 */
	setScan(front: number | null, forward: THREE.Vector3, position: Readonly<THREE.Vector3>): void {
		const plane = this.scanPlane.value;
		if (front === null) plane.set(0, 0, 0, SCAN_OFF);
		else plane.set(forward.x, forward.y, forward.z, -forward.dot(position) - front);
	}

	private async create({ body, wheels }: VehicleDefinition): Promise<LightCarModels | null> {
		try {
			const [bodyModel, ...wheelModels] = await Promise.all([
				this.loadPart(body.modelPath, body.scale),
				...wheels.adjustments.map(() => this.loadPart(wheels.modelPath, wheels.scale)),
			]);
			return { body: bodyModel, wheels: wheelModels };
		} catch (error) {
			console.warn(`Sem carro de luz para ${body.modelPath}:`, error);
			return null;
		}
	}

	private async loadPart(modelPath: string, scale: { x: number; y: number; z: number }): Promise<THREE.Object3D> {
		const model = (await this.loader.loadModel(modelPath.replace(/\.glb$/, ".light.glb"), scale))!;
		model.traverse((child) => {
			// na madrugada e, se o cenário ficar pronto antes do modelo, também nele
			child.layers.enable(NIGHT_LAYER);
			if (!(child instanceof THREE.Mesh || child instanceof THREE.LineSegments)) return;
			const isEdge = child instanceof THREE.LineSegments;
			child.material = isEdge ? this.edgeMaterial : this.shellMaterial;
			child.castShadow = !isEdge;
			if (!isEdge && !child.geometry.hasAttribute("normal")) child.geometry.computeVertexNormals();
		});
		return model;
	}
}
