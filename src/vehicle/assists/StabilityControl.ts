import { atan2, exp } from "../../core/math";
import { StabilityMode, VehicleDefinition } from "../../data/vehicles/types";
import { aerodynamicDownforce } from "../aerodynamics";
import { STANDARD_GRAVITY, VehicleTelemetry } from "../VehicleTelemetry";

/** Entra em ação por inteiro entre estas velocidades (m/s) */
const SPEED_RANGE = [4, 8] as const;
/** Fração da aderência lateral que a guinada pedida pode usar */
const GRIP_SHARE = 0.95;
/** Atraso entre girar o volante e o carro responder, que a guinada pedida acompanha (s) */
const REFERENCE_LAG = 0.1;
/** Tempo para corrigir um erro de guinada (s) e rigidez contra a deriva do carro (1/s²) */
const YAW_RESPONSE_TIME = 0.12;
const SIDESLIP_STIFFNESS = 14;
/** Aceleração angular pedida em que o motor é todo cortado (rad/s²) */
const FULL_ENGINE_CUT = 3;
/** Parte do freio que vai para a outra roda do mesmo lado */
const SECOND_WHEEL_SHARE = 0.35;
/** Aceleração angular a partir da qual conta como sistema agindo (rad/s²) */
const ACTIVE_DEMAND = 0.4;

/**
 * Controle de estabilidade: compara a guinada do carro com a que o volante pede (modelo de bicicleta em regime,
 * limitado pela aderência) e a deriva com a tolerada pelo modo. Saindo de traseira freia a dianteira de fora; saindo
 * de frente, a traseira de dentro; nos dois casos corta motor.
 */
export default class StabilityControl {
	/** Freio extra por roda no passo (N·m; 0/1 dianteiras esquerda/direita, 2/3 traseiras) */
	readonly brakeTorques = [0, 0, 0, 0];
	/** Fração do acelerador que sobra (0–1) */
	throttleScale = 1;
	active = false;
	/** Guinada pedida, já com o atraso do carro (rad/s) */
	private reference = 0;

	private readonly wheelbase: number;
	/** Do centro de massa ao eixo traseiro (m) */
	private readonly rearDistance: number;
	private readonly halfTrack: number;
	private readonly yawInertia: number;
	/** Esterço a mais por aceleração lateral, das curvas dos pneus (rad por m/s²) */
	private readonly understeer: number;
	/** Aceleração lateral que o motorista pode pedir por aceleração contra o chão (adimensional) */
	private readonly lateralShare: number;

	constructor(private readonly definition: Readonly<VehicleDefinition>) {
		const { physics, wheels, tire } = definition;
		const front = wheels.adjustments[0].position;
		this.wheelbase = front.x - wheels.adjustments[2].position.x;
		this.rearDistance = physics.centerOfMass.x - wheels.adjustments[2].position.x;
		this.halfTrack = Math.abs(front.z);
		this.yawInertia = (physics.mass / 12) * (physics.size.x * physics.size.x + physics.size.z * physics.size.z);
		const { stiffness, shape, peakFriction } = tire.lateral;
		this.understeer =
			(1 / tire.axleGrip.front - 1 / tire.axleGrip.rear) / (stiffness * shape * peakFriction * STANDARD_GRAVITY);
		this.lateralShare = GRIP_SHARE * peakFriction;
	}

	/** @param selfSteering parte do esterço que o motorista não pediu (rad): não conta como intenção dele */
	step(telemetry: Readonly<VehicleTelemetry>, mode: Readonly<StabilityMode>, dt: number, selfSteering = 0): void {
		this.release();
		const speed = telemetry.forwardSpeed;
		const authority = Math.min(1, (speed - SPEED_RANGE[0]) / (SPEED_RANGE[1] - SPEED_RANGE[0]));
		if (authority <= 0) {
			this.reference = telemetry.yawRate;
			return;
		}

		const { yawRate } = telemetry;
		const { aerodynamics, physics } = this.definition;
		const pressing = STANDARD_GRAVITY + aerodynamicDownforce(aerodynamics, speed) / physics.mass;
		const limit = (this.lateralShare * pressing) / speed;
		const wanted =
			(speed * (telemetry.steeringAngle - selfSteering)) / (this.wheelbase + this.understeer * speed * speed);
		const bounded = Math.min(limit, Math.max(-limit, wanted));
		this.reference += (bounded - this.reference) * (1 - exp(-dt / REFERENCE_LAG));
		const yawError = beyond(yawRate - this.reference, mode.yawTolerance);
		// no eixo traseiro: no centro do carro, uma curva fechada já daria deriva sem escorregar nada;
		// positiva com a traseira indo para a esquerda do nariz
		const rearLateral = -telemetry.lateralSpeed - yawRate * this.rearDistance;
		const sideslip = beyond(atan2(rearLateral, speed), mode.sideslipTolerance);
		const demand = authority * (SIDESLIP_STIFFNESS * sideslip - yawError / YAW_RESPONSE_TIME);
		if (demand === 0) return;

		const torque = ((Math.abs(demand) * this.yawInertia) / this.halfTrack) * this.definition.physics.wheelRadius;
		const side = demand > 0 ? 0 : 1;
		const oversteer = demand * yawRate < 0;
		this.brakeTorques[side] = torque * (oversteer ? 1 : SECOND_WHEEL_SHARE);
		this.brakeTorques[2 + side] = torque * (oversteer ? SECOND_WHEEL_SHARE : 1);
		this.throttleScale = 1 - Math.min(1, Math.abs(demand) / FULL_ENGINE_CUT);
		this.active = Math.abs(demand) > ACTIVE_DEMAND;
	}

	/** Sem intervir neste passo */
	private release(): void {
		this.brakeTorques.fill(0);
		this.throttleScale = 1;
		this.active = false;
	}

	reset(): void {
		this.release();
		this.reference = 0;
	}
}

/** O que passa da tolerância, com sinal */
function beyond(value: number, tolerance: number): number {
	return value - Math.min(tolerance, Math.max(-tolerance, value));
}
