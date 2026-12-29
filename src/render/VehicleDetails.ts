import * as THREE from "three";
import { GaugeScale, VehicleGaugesConfig } from "../data/vehicles/types";
import { VehicleTelemetry } from "../vehicle/VehicleTelemetry";

/** Giro do volante por radiano de esterço das rodas; menor que o real (~15) para o teclado não girá-lo rápido demais */
const STEERING_WHEEL_RATIO = 6;

/** Constante de tempo dos ponteiros (s) */
const NEEDLE_TIME = 0.05;

/** Intensidade emissiva das lanternas na escala de luz da cena */
const LIGHTS = {
	tail: 0.12,
	brake: 2.6,
	brakeCenter: 2.6,
	reverse: 3,
	daytime: 2,
};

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
		this.tail = ownLight(model, "brake_light", 0xff0010);
		this.brakeCenter = ownLight(model, "brake_light_center", 0xff0010);
		this.reverse = ownLight(model, "reverse_light", 0xfff2e0);
		const daytime = ownLight(model, "daytime_light", 0xffffff);
		if (daytime) daytime.emissiveIntensity = LIGHTS.daytime;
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
		if (this.tail) this.tail.emissiveIntensity = braking ? LIGHTS.brake : LIGHTS.tail;
		if (this.brakeCenter) this.brakeCenter.emissiveIntensity = braking ? LIGHTS.brakeCenter : 0;
		if (this.reverse) this.reverse.emissiveIntensity = telemetry.gear < 0 ? LIGHTS.reverse : 0;
	}

	/** Gira a parte em torno do próprio eixo +Z, que aponta para o motorista (positivo anti-horário) */
	private turn(part: MovingPart | null, angle: number): void {
		if (!part) return;
		this.spin.setFromAxisAngle(AXIS_Z, angle);
		part.node.quaternion.copy(part.rest).multiply(this.spin);
	}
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

/** Troca o material `name` por uma cópia emissiva própria desta instância do modelo */
function ownLight(model: THREE.Object3D, name: string, color: number): THREE.MeshStandardMaterial | null {
	let own: THREE.MeshStandardMaterial | null = null;
	model.traverse((object) => {
		if (!(object instanceof THREE.Mesh)) return;
		const material = object.material as THREE.Material;
		if (material.name !== name || !(material instanceof THREE.MeshStandardMaterial)) return;
		if (!own) {
			own = material.clone();
			// lente escura: a cor vem da luz, não do reflexo difuso
			own.color.multiplyScalar(0.35);
			own.emissive.set(color);
			own.emissiveIntensity = 0;
		}
		object.material = own;
	});
	return own;
}
