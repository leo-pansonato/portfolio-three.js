import { deepFreeze } from "../../core/deepFreeze";
import { PART_EFFECTS, PART_KINDS, PartOffsets, PartScales, VehicleParts } from "../../data/vehicles/parts";
import { VehicleDefinition } from "../../data/vehicles/types";
import { STANDARD_GRAVITY } from "../../vehicle/VehicleTelemetry";

const WHEELS = 4;

/**
 * Carro montado: a definição de fábrica com as peças aplicadas, num objeto novo e congelado. O catálogo não muda.
 * A altura do carro em repouso só muda pelo rebaixamento: mola mais dura ou carro mais leve não o levantam.
 */
export function buildVehicle(base: Readonly<VehicleDefinition>, parts: VehicleParts): VehicleDefinition {
	if (PART_KINDS.every((kind) => parts[kind] === 0)) return base;

	const { scale, add } = combine(parts);
	const { physics, suspension, tire, powertrain, aerodynamics, configs } = base;
	const bareMass = physics.mass * scale.mass;
	const mass = bareMass + add.frontMass;
	const frontAxle = base.wheels.adjustments[0].position.x;
	const springRate = suspension.springRate * scale.springRate;
	const sag = (load: number, rate: number) => (load * STANDARD_GRAVITY) / (WHEELS * rate);
	/** Quanto a suspensão encurta, no comprimento livre e no curso: o batente fica no mesmo lugar do chassi (m) */
	const shortening = sag(physics.mass, suspension.springRate) - sag(mass, springRate) + add.rideDrop;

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
				front: suspension.antiRollStiffness.front * scale.antiRoll,
				rear: suspension.antiRollStiffness.rear * scale.antiRoll,
			},
		},
		tire: {
			...tire,
			longitudinal: {
				...tire.longitudinal,
				peakFriction: tire.longitudinal.peakFriction * scale.grip,
				stiffness: tire.longitudinal.stiffness * scale.tireStiffness,
			},
			lateral: {
				...tire.lateral,
				peakFriction: tire.lateral.peakFriction * scale.grip,
				stiffness: tire.lateral.stiffness * scale.tireStiffness,
			},
			looseGrip: tire.looseGrip * scale.looseGrip,
		},
		powertrain: {
			...powertrain,
			torqueCurve: powertrain.torqueCurve.map(({ rpm, torque }) => ({
				rpm: rpm * scale.revs,
				torque: torque * scale.torque,
			})),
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
			dragCoefficient: aerodynamics.dragCoefficient * scale.drag,
			downforceArea: aerodynamics.downforceArea + add.downforceArea,
		},
		configs: {
			...configs,
			brakeTorque: {
				front: configs.brakeTorque.front * scale.brakeTorque,
				rear: configs.brakeTorque.rear * scale.brakeTorque,
			},
			brakeDiscs: {
				heatCapacity: {
					front: configs.brakeDiscs.heatCapacity.front * scale.discCapacity,
					rear: configs.brakeDiscs.heatCapacity.rear * scale.discCapacity,
				},
				fadeTemperature: configs.brakeDiscs.fadeTemperature + add.fadeTemperature,
			},
			handbrakeTorque: configs.handbrakeTorque * scale.brakeTorque,
			rollingResistanceTorque: (configs.rollingResistanceTorque * scale.rollingResistance * mass) / physics.mass,
		},
	});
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
		antiRoll: 1,
		mass: 1,
		drag: 1,
	};
	const add: PartOffsets = {
		frontMass: 0,
		rideDrop: 0,
		centerOfMassDrop: 0,
		downforceArea: 0,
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
