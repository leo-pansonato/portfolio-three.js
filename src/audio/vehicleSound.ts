import { VehicleDefinition } from "../data/vehicles/types";
import { tireSlideSpeed } from "../vehicle/tireSlide";
import { STANDARD_GRAVITY, VehicleTelemetry } from "../vehicle/VehicleTelemetry";

/** O que os sons de pneus, piso e vento usam do veículo em um quadro (entrada do `SurfaceSynth`) */
export interface VehicleSoundParams {
	/** Deslize da borracha no piso, da roda que mais desliza do eixo (m/s) */
	frontSlide: number;
	rearSlide: number;
	/** Carga dessa roda sobre a carga estática (adimensional) */
	frontLoad: number;
	rearLoad: number;
	/** Velocidade do veículo (m/s) */
	speed: number;
	/** Fração das rodas no chão (0–1) */
	rolling: number;
}

export function createVehicleSoundParams(): VehicleSoundParams {
	return { frontSlide: 0, rearSlide: 0, frontLoad: 0, rearLoad: 0, speed: 0, rolling: 0 };
}

/** Pneus, piso e vento do quadro a partir da telemetria do último passo (o motor é do SampledEngine) */
export function computeVehicleSound(
	telemetry: Readonly<VehicleTelemetry>,
	definition: Readonly<VehicleDefinition>,
	out: VehicleSoundParams,
): VehicleSoundParams {
	const { wheels } = telemetry;
	const { mass, wheelRadius } = definition.physics;
	const staticLoad = (mass * STANDARD_GRAVITY) / Math.max(wheels.length, 1);
	out.frontSlide = out.rearSlide = out.frontLoad = out.rearLoad = 0;
	let contacts = 0;
	for (let i = 0; i < wheels.length; i++) {
		if (!wheels[i].inContact) continue;
		contacts++;
		const slide = tireSlideSpeed(telemetry, i, wheelRadius);
		const load = wheels[i].suspensionForce / staticLoad;
		if (i < 2 && slide > out.frontSlide) {
			out.frontSlide = slide;
			out.frontLoad = load;
		} else if (i >= 2 && slide > out.rearSlide) {
			out.rearSlide = slide;
			out.rearLoad = load;
		}
	}
	out.speed = telemetry.speed;
	out.rolling = wheels.length > 0 ? contacts / wheels.length : 0;
	return out;
}
