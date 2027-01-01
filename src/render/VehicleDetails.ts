import * as THREE from "three";
import { GaugeScale, VehicleGaugesConfig } from "../data/vehicles/types";
import { LightHalo } from "./lightHalo";
import { cloneVehicleMaterial } from "./shaderVariants";
import { VehicleTelemetry } from "../vehicle/VehicleTelemetry";

/** Giro do volante por radiano de esterço das rodas; menor que o real (~15) para o teclado não girá-lo rápido demais */
const STEERING_WHEEL_RATIO = 6;

/** Constante de tempo dos ponteiros (s) */
const NEEDLE_TIME = 0.05;

/** Intensidade emissiva das lanternas na escala de luz da cena */
const LIGHTS = {
	tail: 0.12,
	brake: 1.3,
	/** Em close, a intensidade de frenagem estoura o vermelho */
	brakeCloseUp: 0.42,
	brakeCenter: 1.3,
	reverse: 3,
	daytime: 2,
};

/** Halo da luz de freio acesa: dirigindo e no close da abertura, em que ela ocupa mais da tela */
const HALO = { brake: 12, brakeCloseUp: 5 };

interface MovingPart {
	node: THREE.Object3D;
	rest: THREE.Quaternion;
}

/**
 * Partes vivas do modelo carregado: volante, ponteiros e luzes, achados pelos nomes que tools/assets grava.
 * Partes ausentes são ignoradas. As luzes usam cópias dos materiais, liberadas junto com a malha.
 */
export default class VehicleDetails {
	private readonly steering: MovingPart | null;
	private readonly speedometer: MovingPart | null;
	private readonly tachometer: MovingPart | null;
	private readonly tail: THREE.MeshStandardMaterial | null;
	private readonly brakeCenter: THREE.MeshStandardMaterial | null;
	private readonly reverse: THREE.MeshStandardMaterial | null;
	private readonly daytime: THREE.MeshStandardMaterial | null;
	private readonly glass: THREE.Mesh[] = [];
	/** Luzes de freio acesas para o close da abertura, com o pedal solto (0–1) */
	brakeLightShow = 0;
	private readonly tailHalo: LightHalo = { value: 0 };
	private readonly brakeCenterHalo: LightHalo = { value: 0 };
	/** Tempo desde a partida (s); null = apagado */
	private ignitionTime: number | null = null;
	private speedKmh = 0;
	private rpm = 0;
	private readonly spin = new THREE.Quaternion();

	constructor(
		model: THREE.Object3D,
		private readonly gauges: VehicleGaugesConfig,
	) {
		this.steering = findPart(model, "part_steering");
		this.speedometer = findPart(model, "part_needle_speedo");
		this.tachometer = findPart(model, "part_needle_tacho");
		this.tail = ownLight(model, "brake_light", 0xff0010, this.tailHalo);
		this.brakeCenter = ownLight(model, "brake_light_center", 0xff0010, this.brakeCenterHalo);
		this.reverse = ownLight(model, "reverse_light", 0xfff2e0);
		this.daytime = ownLight(model, "daytime_light", 0xffffff);
		model.traverse((object) => {
			if (object instanceof THREE.Mesh && isGlass(object.material)) this.glass.push(object);
		});
	}

	/** Some com os vidros para quem olha de dentro: espelhados, eles cobririam a pista com o reflexo do céu */
	set seenFromInside(inside: boolean) {
		for (const mesh of this.glass) mesh.visible = !inside;
	}

	/** Partida: os faróis diurnos piscam e acendem */
	ignite(): void {
		this.ignitionTime = 0;
	}

	/** @param steeringAngle esterço interpolado das rodas dianteiras (rad; positivo à esquerda) */
	update(telemetry: Readonly<VehicleTelemetry>, steeringAngle: number, deltaTime: number): void {
		const follow = 1 - Math.exp(-deltaTime / NEEDLE_TIME);
		this.speedKmh += (Math.abs(telemetry.forwardSpeed) * 3.6 - this.speedKmh) * follow;
		this.rpm += (telemetry.engineRpm - this.rpm) * follow;

		this.turn(this.steering, steeringAngle * STEERING_WHEEL_RATIO);
		this.turn(this.speedometer, -needleAngle(this.gauges.speedometer, this.speedKmh));
		this.turn(this.tachometer, -needleAngle(this.gauges.tachometer, this.rpm));

		const braking = telemetry.brake > 0;
		const tail = THREE.MathUtils.lerp(LIGHTS.tail, LIGHTS.brakeCloseUp, this.brakeLightShow);
		this.tailHalo.value = braking ? HALO.brake : HALO.brakeCloseUp * this.brakeLightShow;
		this.brakeCenterHalo.value = braking ? HALO.brake : 0;
		if (this.tail) this.tail.emissiveIntensity = braking ? LIGHTS.brake : tail;
		if (this.brakeCenter) this.brakeCenter.emissiveIntensity = braking ? LIGHTS.brakeCenter : 0;
		if (this.ignitionTime !== null) this.ignitionTime += deltaTime;
		if (this.daytime) this.daytime.emissiveIntensity = LIGHTS.daytime * ignitionLevel(this.ignitionTime);
		if (this.reverse) this.reverse.emissiveIntensity = telemetry.gear < 0 ? LIGHTS.reverse : 0;
	}

	/** Gira a parte em torno do próprio eixo +Z, que aponta para o motorista (positivo anti-horário) */
	private turn(part: MovingPart | null, angle: number): void {
		if (!part) return;
		this.spin.setFromAxisAngle(AXIS_Z, angle);
		part.node.quaternion.copy(part.rest).multiply(this.spin);
	}
}

/** Brilho relativo dos faróis diurnos `time` s depois da partida: dois lampejos, um pico e o nível normal */
export function ignitionLevel(time: number | null): number {
	if (time === null) return 0;
	if (time < 0.07) return 1.5;
	if (time < 0.16) return 0;
	return 1 + 4 * Math.exp(-(time - 0.16) / 0.18);
}

const AXIS_Z = new THREE.Vector3(0, 0, 1);

/** Ângulo horário do ponteiro a partir da posição em que ele foi modelado (rad) */
export function needleAngle(scale: GaugeScale, value: number): number {
	return (THREE.MathUtils.clamp(value, 0, scale.max) - scale.restValue) * scale.radiansPerUnit;
}

function findPart(model: THREE.Object3D, name: string): MovingPart | null {
	const node = model.getObjectByName(name);
	return node ? { node, rest: node.quaternion.clone() } : null;
}

/** Vidro dos modelos: película transparente, metálica e lisa como um espelho */
function isGlass(material: THREE.Material): boolean {
	return (
		material instanceof THREE.MeshStandardMaterial &&
		material.transparent &&
		material.metalness === 1 &&
		material.roughness === 0
	);
}

/** Troca o material `name` por uma cópia emissiva própria desta instância do modelo */
function ownLight(
	model: THREE.Object3D,
	name: string,
	color: number,
	halo?: LightHalo,
): THREE.MeshStandardMaterial | null {
	let own: THREE.MeshStandardMaterial | null = null;
	model.traverse((object) => {
		if (!(object instanceof THREE.Mesh)) return;
		const material = object.material as THREE.Material;
		if (material.name !== name || !(material instanceof THREE.MeshStandardMaterial)) return;
		if (!own) {
			own = cloneVehicleMaterial(material, halo);
			// lente escura: a cor vem da luz, não do reflexo difuso
			own.color.multiplyScalar(0.35);
			own.emissive.set(color);
			own.emissiveIntensity = 0;
		}
		object.material = own;
	});
	return own;
}
