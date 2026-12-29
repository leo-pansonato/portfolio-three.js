import * as THREE from "three";
import ModelLoader from "../loaders/ModelLoader";
import { VehicleDefinition } from "../data/vehicles";
import { NIGHT_LAYER } from "./layers";

export interface LightCarModels {
	body: THREE.Object3D;
	wheels: THREE.Object3D[];
}

const EDGE_MATERIAL = "light_edges";

/**
 * Carro de luz: os vincos do modelo real como linhas, sobre um casco escuro que esconde as de trás.
 * Ocupa o lugar do veículo enquanto o modelo completo carrega. Os arquivos (`<modelo>.light.glb`, gerados por
 * tools/assets) e os dois materiais ficam em memória para as próximas trocas.
 */
export default class LightCar {
	readonly edgeMaterial = new THREE.ShaderMaterial({
		name: EDGE_MATERIAL,
		uniforms: { radiance: { value: new THREE.Color(1, 0.8, 0.58).multiplyScalar(1.3) } },
		vertexShader: /* glsl */ `
			void main() {
				gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
				// à frente do casco simplificado, que passa alguns milímetros por fora
				gl_Position.z -= 0.0006 * gl_Position.w;
			}
		`,
		fragmentShader: /* glsl */ `
			uniform vec3 radiance;
			void main() {
				gl_FragColor = vec4(radiance, 1.0);
				#include <tonemapping_fragment>
				#include <colorspace_fragment>
			}
		`,
	});

	readonly shellMaterial = new THREE.ShaderMaterial({
		name: "light_shell",
		uniforms: { rim: { value: new THREE.Color(0.16, 0.2, 0.3) } },
		vertexShader: /* glsl */ `
			varying vec3 vView;
			varying vec3 vNormal;
			void main() {
				vec4 view = modelViewMatrix * vec4(position, 1.0);
				vView = view.xyz;
				vNormal = normalMatrix * normal;
				gl_Position = projectionMatrix * view;
			}
		`,
		fragmentShader: /* glsl */ `
			uniform vec3 rim;
			varying vec3 vView;
			varying vec3 vNormal;
			void main() {
				float facing = abs(dot(normalize(vNormal), normalize(vView)));
				gl_FragColor = vec4(vec3(0.004, 0.005, 0.008) + rim * pow(1.0 - facing, 4.0), 1.0);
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

	/** Verdadeiro se o objeto é daqui: quem troca as meshes do veículo não deve liberar seus recursos */
	static owns(object: THREE.Object3D): boolean {
		return object.userData.lightCar === true;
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
		model.userData.lightCar = true;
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
