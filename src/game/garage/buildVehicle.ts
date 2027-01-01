import { deepFreeze } from "../../core/deepFreeze";
import { sameBuild, STOCK_BUILD, VehicleBuild } from "../../data/vehicles/build";
import { PART_EFFECTS, PART_KINDS, PartOffsets, PartScales, VehicleParts } from "../../data/vehicles/parts";
import { activeTuning, Tuning, TuningKind } from "../../data/vehicles/tuning";
import { DifferentialConfig, VehicleDefinition, WheelAlignment } from "../../data/vehicles/types";
import { STANDARD_GRAVITY } from "../../vehicle/VehicleTelemetry";

const WHEELS = 4;
const DEGREE = Math.PI / 180;
/** Diferença para a pressão de fábrica em que o pneu segura mais (bar), e quanto perde ao quadrado longe dela (1/bar²) */
const BEST_PRESSURE = -0.2;
const PRESSURE_LOSS = 0.12;
/** Por bar a mais: resposta mais rápida, menos resistência ao rolamento e menos aderência em piso solto */
const PRESSURE_STIFFNESS = 0.15;
const PRESSURE_ROLLING = 0.25;
const PRESSURE_LOOSE = 0.3;

/**
 * Carro montado: a definição de fábrica com as peças e os ajustes aplicados, num objeto novo e congelado. O catálogo não muda.
 * Só valem os ajustes que as peças permitem. A altura do carro em repouso só muda pelo rebaixamento e pelo ajuste de
 * altura: mola mais dura ou carro mais leve não o levantam.
 */
export function buildVehicle(base: Readonly<VehicleDefinition>, build: VehicleBuild): VehicleDefinition {
	if (sameBuild(build, STOCK_BUILD)) return base;

	const tuning = activeTuning(build.tuning, build.parts);
	/** Ajuste em pontos percentuais como fator */
	const percent = (kind: TuningKind) => 1 + tuning[kind] / 100;
	const { scale, add } = combine(build.parts);
	const { physics, suspension, tire, powertrain, aerodynamics, configs } = base;
	const bareMass = physics.mass * scale.mass;
	const mass = bareMass + add.frontMass;
	const frontAxle = base.wheels.adjustments[0].position.x;
	const springRate = suspension.springRate * scale.springRate;
	const sag = (load: number, rate: number) => (load * STANDARD_GRAVITY) / (WHEELS * rate);
	/** Quanto a suspensão encurta, no comprimento livre e no curso: o batente fica no mesmo lugar do chassi (m) */
	const shortening = sag(physics.mass, suspension.springRate) - sag(mass, springRate) + add.rideDrop;
	const axle = (end: "front" | "rear") => {
		const spring = percent(`${end}Spring`);
		return {
			spring,
			compression: percent(`${end}Bump`),
			rebound: percent(`${end}Rebound`),
			drop: sag(mass, springRate) - sag(mass, springRate * spring) - tuning[`${end}Height`] / 1000,
		};
	};
	/** Torque de freio de um par de rodas, um de cada eixo (N·m): o ajuste só muda como ele se divide */
	const brakeTorque = (configs.brakeTorque.front + configs.brakeTorque.rear) * scale.brakeTorque;
	const frontBrake = configs.brakeTorque.front / (configs.brakeTorque.front + configs.brakeTorque.rear);
	const brakeShare = frontBrake + tuning.brakeBalance / 100;
	const brakeForce = brakeTorque * percent("brakeForce");
	const pressure = { front: tuning.frontPressure / 10, rear: tuning.rearPressure / 10 };
	const meanPressure = (pressure.front + pressure.rear) / 2;
	const stiffness = scale.tireStiffness * (1 + PRESSURE_STIFFNESS * meanPressure);
	const frontDownforce =
		aerodynamics.downforceArea * aerodynamics.downforceFront + add.frontDownforce * percent("frontAero");
	const downforce =
		frontDownforce +
		aerodynamics.downforceArea * (1 - aerodynamics.downforceFront) +
		add.rearDownforce * percent("rearAero");
	/** Quanto do ar que as peças apertam sobra com o ajuste: o arrasto delas acompanha */
	const partsDownforce = add.frontDownforce + add.rearDownforce;
	const wing = partsDownforce > 0 ? (downforce - aerodynamics.downforceArea) / partsDownforce : 1;

	return deepFreeze({
		...base,
		physics: {
			...physics,
			mass,
			centerOfMass: {
				x: (bareMass * physics.centerOfMass.x + add.frontMass * frontAxle) / mass,
				y: physics.centerOfMass.y - add.centerOfMassDrop,
				z: physics.centerOfMass.z,
			},
			suspensionRestLength: physics.suspensionRestLength - shortening,
		},
		suspension: {
			...suspension,
			springRate,
			compressionDamping: suspension.compressionDamping * scale.damping,
			reboundDamping: suspension.reboundDamping * scale.damping,
			maxCompression: suspension.maxCompression - shortening,
			antiRollStiffness: {
				front: suspension.antiRollStiffness.front * scale.frontAntiRoll * percent("frontBar"),
				rear: suspension.antiRollStiffness.rear * scale.rearAntiRoll * percent("rearBar"),
			},
			axles: { front: axle("front"), rear: axle("rear") },
		},
		tire: {
			...tire,
			longitudinal: {
				...tire.longitudinal,
				peakFriction: tire.longitudinal.peakFriction * scale.grip,
				stiffness: tire.longitudinal.stiffness * stiffness,
			},
			lateral: {
				...tire.lateral,
				peakFriction: tire.lateral.peakFriction * scale.grip,
				stiffness: tire.lateral.stiffness * stiffness,
			},
			looseGrip: tire.looseGrip * scale.looseGrip * (1 - PRESSURE_LOOSE * meanPressure),
			axleGrip: {
				front: tire.axleGrip.front * pressureGrip(pressure.front),
				rear: tire.axleGrip.rear * pressureGrip(pressure.rear),
			},
			pressure: { front: tire.pressure.front + pressure.front, rear: tire.pressure.rear + pressure.rear },
		},
		alignment: {
			factory: base.alignment.factory,
			current: align(base.alignment.factory, tuning),
		},
		powertrain: {
			...powertrain,
			torqueCurve: powertrain.torqueCurve.map(({ rpm, torque }) => ({
				rpm: rpm * scale.revs,
				torque: torque * scale.torque,
			})),
			gearRatios: powertrain.gearRatios.map((ratio, i) => ratio * percent(`gear${i + 1}` as TuningKind)),
			finalDriveRatio: powertrain.finalDriveRatio * percent("finalDrive"),
			differentials: tuneDifferentials(powertrain.differentials, tuning),
			revLimitRpm: powertrain.revLimitRpm * scale.revs,
			upshiftRpm: powertrain.upshiftRpm * scale.revs,
			efficiency: powertrain.efficiency * scale.efficiency,
			shiftTime: powertrain.shiftTime * scale.shiftTime,
			topSpeed: powertrain.topSpeed * scale.topSpeed,
			// a embreagem acompanha o motor; senão patinaria com o torque novo
			clutch: { ...powertrain.clutch, maxTorque: powertrain.clutch.maxTorque * scale.torque },
		},
		aerodynamics: {
			...aerodynamics,
			dragCoefficient: aerodynamics.dragCoefficient * (1 + (scale.drag - 1) * wing),
			downforceArea: downforce,
			downforceFront: downforce > 0 ? frontDownforce / downforce : aerodynamics.downforceFront,
		},
		configs: {
			...configs,
			brakeTorque: {
				front: brakeForce * brakeShare,
				rear: brakeForce * (1 - brakeShare),
			},
			brakeDiscs: {
				heatCapacity: {
					front: configs.brakeDiscs.heatCapacity.front * scale.discCapacity,
					rear: configs.brakeDiscs.heatCapacity.rear * scale.discCapacity,
				},
				fadeTemperature: configs.brakeDiscs.fadeTemperature + add.fadeTemperature,
			},
			handbrakeTorque: configs.handbrakeTorque * scale.brakeTorque,
			rollingResistanceTorque:
				(configs.rollingResistanceTorque *
					scale.rollingResistance *
					(1 - PRESSURE_ROLLING * meanPressure) *
					mass) /
				physics.mass,
		},
	});
}

/** Aderência em relação à da pressão de fábrica */
function pressureGrip(change: number): number {
	const distance = change - BEST_PRESSURE;
	return 1 - PRESSURE_LOSS * (distance * distance - BEST_PRESSURE * BEST_PRESSURE);
}

type Differentials = VehicleDefinition["powertrain"]["differentials"];

function tuneDifferentials({ front, rear, center }: Differentials, tuning: Tuning): Differentials {
	const lock = (factory: number, change: number) => Math.min(1, Math.max(0, factory + change / 100));
	const tune = (config: DifferentialConfig, power: number, coast: number): DifferentialConfig => ({
		...config,
		powerLocking: lock(config.powerLocking, power),
		coastLocking: lock(config.coastLocking, coast),
	});
	return {
		...(front && { front: tune(front, tuning.frontPower, tuning.frontCoast) }),
		...(rear && { rear: tune(rear, tuning.rearPower, tuning.rearCoast) }),
		...(center && { center: { ...center, torqueSplit: center.torqueSplit - tuning.centerSplit / 100 } }),
	};
}

/** Efeito somado de todas as peças: fatores se multiplicam, somas se acumulam */
function combine(parts: VehicleParts): { scale: PartScales; add: PartOffsets } {
	const scale: PartScales = {
		grip: 1,
		looseGrip: 1,
		tireStiffness: 1,
		rollingResistance: 1,
		torque: 1,
		revs: 1,
		topSpeed: 1,
		shiftTime: 1,
		efficiency: 1,
		brakeTorque: 1,
		discCapacity: 1,
		springRate: 1,
		damping: 1,
		frontAntiRoll: 1,
		rearAntiRoll: 1,
		mass: 1,
		drag: 1,
	};
	const add: PartOffsets = {
		frontMass: 0,
		rideDrop: 0,
		centerOfMassDrop: 0,
		frontDownforce: 0,
		rearDownforce: 0,
		fadeTemperature: 0,
	};
	for (const kind of PART_KINDS) {
		const level = parts[kind];
		if (level === 0) continue;
		const effect = PART_EFFECTS[kind][level - 1];
		for (const [name, value] of Object.entries(effect.scale ?? {})) scale[name as keyof PartScales] *= value;
		for (const [name, value] of Object.entries(effect.add ?? {})) add[name as keyof PartOffsets] += value;
	}
	return { scale, add };
}

/** Geometria das rodas com o ajuste; sem mudança, a própria de fábrica, e a física pula a conta */
function align(factory: WheelAlignment, tuning: Tuning): WheelAlignment {
	const { frontCamber, rearCamber, frontToe, rearToe, caster } = tuning;
	if (!(frontCamber || rearCamber || frontToe || rearToe || caster)) return factory;
	const add = (angle: number, tenths: number) => angle + (tenths / 10) * DEGREE;
	return {
		camber: { front: add(factory.camber.front, frontCamber), rear: add(factory.camber.rear, rearCamber) },
		toe: { front: add(factory.toe.front, frontToe), rear: add(factory.toe.rear, rearToe) },
		caster: add(factory.caster, caster),
	};
}
