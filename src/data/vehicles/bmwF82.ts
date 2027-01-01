import hulls from "./hulls.json";
import { CameraMode, VehicleDefinition } from "./types";

const DEGREE = Math.PI / 180;
/** Estimativa */
const ALIGNMENT = {
	camber: { front: -1 * DEGREE, rear: -1.7 * DEGREE },
	toe: { front: 0, rear: 0 },
	caster: 7 * DEGREE,
};
const STOCK_AXLE = { spring: 1, compression: 1, rebound: 1, drop: 0 };

export const bmwF82: VehicleDefinition = {
	name: "BMW M4",
	body: {
		modelPath: "assets/models/bmw_m4_f82.glb",
		scale: { x: 1, y: 1, z: 1 },
		position: { x: 0.2, y: -0.66, z: 0 },
		rotation: { x: 0, y: Math.PI / 2, z: 0 },
		gauges: {
			speedometer: { restValue: 165, max: 330, radiansPerUnit: 0.0126 },
			tachometer: { restValue: 4000, max: 8000, radiansPerUnit: 0.00044 },
		},
		tailLight: { x: -2.17, y: 0.04, z: 0.62 },
	},
	physics: {
		mass: 1612,
		size: { x: 4.6, y: 1.2, z: 1.8 },
		hulls: [hulls.bmw_m4_f82.body, hulls.bmw_m4_f82.cabin],
		// 52% do peso na dianteira
		centerOfMass: { x: 0.14, y: -0.27, z: 0 },
		wheelRadius: 0.33,
		treadWidth: 0.26,
		wheelInertia: 1.3,
		suspensionRestLength: 0.52,
	},
	suspension: {
		springRate: 48400,
		compressionDamping: 4400,
		reboundDamping: 4960,
		maxCompression: 0.2,
		bumpStopLength: 0.08,
		bumpStopStiffness: 1e7,
		tireStiffness: 270000,
		antiRollStiffness: { front: 25000, rear: 12000 },
		axles: { front: STOCK_AXLE, rear: STOCK_AXLE },
	},
	tire: {
		longitudinal: { stiffness: 16, shape: 1.5, peakFriction: 1.16, curvature: 0 },
		lateral: { stiffness: 19, shape: 1.3, peakFriction: 1.13, curvature: 0 },
		lowSpeedThreshold: 1,
		referenceLoad: 3950,
		loadExponent: 0.85,
		// 255 mm na frente, 275 mm atrás
		axleGrip: { front: 1, rear: 1.12 },
		looseGrip: 1,
		// estimativa
		pressure: { front: 2.2, rear: 2.4 },
	},
	alignment: { factory: ALIGNMENT, current: ALIGNMENT },
	powertrain: {
		torqueCurve: [
			{ rpm: 750, torque: 320 },
			{ rpm: 1000, torque: 400 },
			{ rpm: 1850, torque: 550 },
			{ rpm: 5500, torque: 550 },
			{ rpm: 7300, torque: 415 },
			{ rpm: 7600, torque: 380 },
		],
		idleRpm: 750,
		revLimitRpm: 7600,
		upshiftRpm: 7300,
		downshiftRpm: 3000,
		gearRatios: [4.806, 2.593, 1.701, 1.277, 1.0, 0.844, 0.671],
		reverseRatio: 4.172,
		finalDriveRatio: 3.462,
		efficiency: 0.86,
		engineInertia: 0.2,
		shiftTime: 0.1,
		topSpeed: 280 / 3.6,
		boostTorqueMultiplier: 1.3,
		friction: { idleTorque: 25, revLimitTorque: 80 },
		clutch: { maxTorque: 1000, engagementStartRpm: 750, engagementRpm: 3000 },
		differentials: {
			rear: { torqueSplit: 0.5, preloadTorque: 40, powerLocking: 0.2, coastLocking: 0.1, viscousCoupling: 0 },
		},
	},
	aerodynamics: {
		dragCoefficient: 0.34,
		frontalArea: 2.2,
		downforceArea: 0,
		downforceFront: 0.45,
	},
	sound: {
		engineBank: "audio/engines/bmw_s55.json",
	},
	cameraSettings: {
		[CameraMode.THIRD_PERSON]: {
			distance: 5,
			height: 1.6,
			fov: 60,
			lerpSpeed: 0.1,
			lookAtOffset: { y: 1, x: 0, z: 0 },
		},
		[CameraMode.HOOD]: {
			fov: 80,
			lerpSpeed: 0.2,
			offset: { x: 0, y: 1, z: 1.3 },
			distance: 0,
			height: 0,
			lookAtOffset: { y: 0 },
		},
		[CameraMode.FIRST_PERSON]: {
			fov: 70,
			lerpSpeed: 0.3,
			offset: { x: 0.36, y: 1.04, z: -0.3 },
			distance: 0,
			height: 0,
			lookAtOffset: { y: 0 },
		},
	},
	configs: {
		brakeTorque: { front: 2900, rear: 1500 },
		// discos de 380 e 370 mm: ~10 e ~8 kg de ferro (estimativa)
		brakeDiscs: { heatCapacity: { front: 5500, rear: 4400 }, fadeTemperature: 500 },
		rollingResistanceTorque: 15.6,
		handbrakeTorque: 2000,
		maxSteerVal: 0.5,
		steerSpeed: 1.3,
		steerReturn: 2.0,
		tractionDisplacement: "rear",
	},
	assists: {
		stabilityName: "DSC",
		stability: {
			normal: { label: "DSC", yawTolerance: 0.1, sideslipTolerance: 0.09, tractionSlip: 1 },
			sport: { label: "MDM", yawTolerance: 0.25, sideslipTolerance: 0.2, tractionSlip: 1.6 },
		},
	},
	wheels: {
		modelPath: "assets/models/wheel.glb",
		scale: { x: 0.85, y: 0.85, z: 0.85 },
		adjustments: [
			{ position: { x: 1.494, y: 0, z: -0.8 }, rotation: { x: -Math.PI / 2, y: 0, z: Math.PI / 2 } },
			{ position: { x: 1.494, y: 0, z: 0.8 }, rotation: { x: -Math.PI / 2, y: 0, z: Math.PI / 2 } },
			{ position: { x: -1.328, y: 0, z: -0.81 }, rotation: { x: -Math.PI / 2, y: 0, z: Math.PI / 2 } },
			{ position: { x: -1.328, y: 0, z: 0.81 }, rotation: { x: -Math.PI / 2, y: 0, z: Math.PI / 2 } },
		],
	},
};
