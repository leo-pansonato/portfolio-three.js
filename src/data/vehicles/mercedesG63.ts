import hulls from "./hulls.json";
import { CameraMode, VehicleDefinition } from "./types";

const DEGREE = Math.PI / 180;
/** Estimativa */
const ALIGNMENT = {
	camber: { front: -0.5 * DEGREE, rear: -0.5 * DEGREE },
	toe: { front: 0, rear: 0 },
	caster: 6 * DEGREE,
};
const STOCK_AXLE = { spring: 1, compression: 1, rebound: 1, drop: 0 };

export const mercedesG63: VehicleDefinition = {
	name: "Mercedes G63",
	body: {
		modelPath: "assets/models/mercedes_g63.glb",
		scale: { x: 1, y: 1, z: 1 },
		position: { x: 0, y: -0.66, z: 0 },
		rotation: { x: 0, y: Math.PI / 2, z: 0 },
		gauges: {
			speedometer: { restValue: 0, max: 300, radiansPerUnit: 0.0147 },
			tachometer: { restValue: 0, max: 8000, radiansPerUnit: 0.00055 },
		},
		tailLight: { x: -2.05, y: -0.28, z: 0.7 },
	},
	physics: {
		mass: 2620,
		size: { x: 4.6, y: 1.2, z: 1.8 },
		hulls: [hulls.mercedes_g63.body, hulls.mercedes_g63.cabin],
		// 53% do peso na dianteira
		centerOfMass: { x: 0.18, y: -0.28, z: 0 },
		wheelRadius: 0.38,
		treadWidth: 0.29,
		wheelInertia: 2.3,
		suspensionRestLength: 0.8,
	},
	suspension: {
		springRate: 65500,
		compressionDamping: 7000,
		reboundDamping: 8000,
		maxCompression: 0.25,
		bumpStopLength: 0.08,
		bumpStopStiffness: 1e7,
		tireStiffness: 320000,
		antiRollStiffness: { front: 30000, rear: 15000 },
		axles: { front: STOCK_AXLE, rear: STOCK_AXLE },
	},
	tire: {
		longitudinal: { stiffness: 13.5, shape: 1.5, peakFriction: 1.1, curvature: 0 },
		lateral: { stiffness: 15, shape: 1.3, peakFriction: 0.95, curvature: 0 },
		lowSpeedThreshold: 1,
		referenceLoad: 6430,
		loadExponent: 0.85,
		axleGrip: { front: 1, rear: 1.12 },
		looseGrip: 1,
		// estimativa
		pressure: { front: 2.2, rear: 2.5 },
	},
	alignment: { factory: ALIGNMENT, current: ALIGNMENT },
	powertrain: {
		torqueCurve: [
			{ rpm: 650, torque: 450 },
			{ rpm: 1000, torque: 550 },
			{ rpm: 2500, torque: 850 },
			{ rpm: 3500, torque: 850 },
			{ rpm: 6000, torque: 684 },
			{ rpm: 6500, torque: 600 },
		],
		idleRpm: 650,
		revLimitRpm: 6500,
		upshiftRpm: 6200,
		downshiftRpm: 2200,
		gearRatios: [5.35, 3.24, 2.25, 1.64, 1.21, 1.0, 0.87, 0.72, 0.6],
		reverseRatio: 4.8,
		finalDriveRatio: 3.27,
		efficiency: 0.9,
		engineInertia: 0.4,
		shiftTime: 0.12,
		topSpeed: 220 / 3.6,
		boostTorqueMultiplier: 1.3,
		friction: { idleTorque: 30, revLimitTorque: 100 },
		clutch: { maxTorque: 1300, engagementStartRpm: 1800, engagementRpm: 2500 },
		torqueConverter: { stallRpm: 2500, stallTorqueRatio: 1.5, couplingSpeedRatio: 0.85 },
		differentials: {
			front: { torqueSplit: 0.5, preloadTorque: 0, powerLocking: 0, coastLocking: 0, viscousCoupling: 0 },
			rear: { torqueSplit: 0.5, preloadTorque: 0, powerLocking: 0, coastLocking: 0, viscousCoupling: 0 },
			center: { torqueSplit: 0.4, preloadTorque: 100, powerLocking: 0.3, coastLocking: 0.15, viscousCoupling: 0 },
		},
	},
	aerodynamics: {
		dragCoefficient: 0.54,
		frontalArea: 2.95,
		downforceArea: 0,
		downforceFront: 0.45,
	},
	sound: {
		// G63 provisoriamente com o banco do S55 até haver gravação do M177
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
			fov: 75,
			lerpSpeed: 0.2,
			offset: { x: 0, y: 1.08, z: 1.3 },
			distance: 0,
			height: 0,
			lookAtOffset: { y: 0 },
		},
		[CameraMode.FIRST_PERSON]: {
			fov: 90,
			lerpSpeed: 0.3,
			offset: { x: 0.4, y: 1.2, z: -0.16 },
			distance: 0,
			height: 0,
			lookAtOffset: { y: 0 },
		},
	},
	configs: {
		brakeTorque: { front: 5200, rear: 2400 },
		// discos de 400 e 370 mm: ~15 e ~11 kg de ferro (estimativa)
		brakeDiscs: { heatCapacity: { front: 8200, rear: 6000 }, fadeTemperature: 500 },
		rollingResistanceTorque: 34,
		handbrakeTorque: 2900,
		maxSteerVal: 0.5,
		steerSpeed: 2.0,
		steerReturn: 2.0,
		tractionDisplacement: "all",
	},
	assists: {
		stabilityName: "ESP",
		stability: {
			normal: { label: "ESP", yawTolerance: 0.1, sideslipTolerance: 0.09, tractionSlip: 1 },
			sport: { label: "SPORT", yawTolerance: 0.25, sideslipTolerance: 0.2, tractionSlip: 1.6 },
		},
	},
	wheels: {
		modelPath: "assets/models/wheel.glb",
		scale: { x: 1, y: 1, z: 1 },
		adjustments: [
			{ position: { x: 1.48, y: 0, z: -0.8 }, rotation: { x: -Math.PI / 2, y: 0, z: Math.PI / 2 } },
			{ position: { x: 1.48, y: 0, z: 0.8 }, rotation: { x: -Math.PI / 2, y: 0, z: Math.PI / 2 } },
			{ position: { x: -1.29, y: 0, z: -0.8 }, rotation: { x: -Math.PI / 2, y: 0, z: Math.PI / 2 } },
			{ position: { x: -1.29, y: 0, z: 0.8 }, rotation: { x: -Math.PI / 2, y: 0, z: Math.PI / 2 } },
		],
	},
};
