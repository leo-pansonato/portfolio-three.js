import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { getVehicleDefinition } from "../../src/data/vehicles";
import BrakeSparks from "../../src/render/BrakeSparks";
import { cloneVehicleMaterial, unifyShaderVariant } from "../../src/render/shaderVariants";
import TireMarks from "../../src/render/TireMarks";
import TireSmoke from "../../src/render/TireSmoke";
import VehicleDetails, { needleAngle } from "../../src/render/VehicleDetails";
import { createSurfaceSample, SurfaceSample } from "../../src/world/SurfaceProbe";
import { createVehicleTelemetry } from "../../src/vehicle/VehicleTelemetry";

const FLAT = createSurfaceSample();
const GAUGES = getVehicleDefinition("bmw_f82")!.body.gauges;

describe("VehicleDetails", () => {
	it("a cópia emissiva mantém o shader dos veículos, que `clone` perde", () => {
		const { lamps, shared } = setup();
		unifyShaderVariant(shared);
		const own = cloneVehicleMaterial(shared);
		expect(own.onBeforeCompile).not.toBe(THREE.Material.prototype.onBeforeCompile);
		expect(own.customProgramCacheKey()).toBe(shared.customProgramCacheKey());
		expect(own.map).toBe(shared.map);
		expect((lamps[0].material as THREE.Material).customProgramCacheKey()).toBe(own.customProgramCacheKey());
	});

	function setup() {
		const model = new THREE.Group();
		const shared = new THREE.MeshStandardMaterial({ name: "brake_light" });
		const lamps = [0, 1].map(() => new THREE.Mesh(new THREE.BoxGeometry(), shared));
		const wheel = new THREE.Object3D();
		wheel.name = "part_steering";
		wheel.rotation.x = 0.4;
		model.add(...lamps, wheel);
		return {
			shared,
			lamps,
			wheel,
			details: new VehicleDetails(model, GAUGES),
			telemetry: createVehicleTelemetry(),
		};
	}

	it("acende o freio numa cópia do material, sem tocar no do cache", () => {
		const { shared, lamps, details, telemetry } = setup();
		const own = lamps[0].material;
		expect(own).not.toBe(shared);
		expect(lamps[1].material).toBe(own);

		details.update(telemetry, 0, 1 / 60);
		const tail = own.emissiveIntensity;
		telemetry.brake = 0.5;
		details.update(telemetry, 0, 1 / 60);
		expect(own.emissiveIntensity).toBeGreaterThan(5 * tail);
		expect(shared.emissive.getHex()).toBe(0);
	});

	it("esconde só os vidros para quem olha de dentro", () => {
		const model = new THREE.Group();
		const add = (material: THREE.MeshStandardMaterialParameters) => {
			const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(material));
			model.add(mesh);
			return mesh;
		};
		const windshield = add({ transparent: true, metalness: 1, roughness: 0 });
		const others = [
			add({ metalness: 1, roughness: 0 }),
			add({ transparent: true, metalness: 0.6, roughness: 0.1 }),
		];
		const details = new VehicleDetails(model, GAUGES);
		details.seenFromInside = true;
		expect(windshield.visible).toBe(false);
		expect(others.every((mesh) => mesh.visible)).toBe(true);
		details.seenFromInside = false;
		expect(windshield.visible).toBe(true);
	});

	it("gira o volante em torno do próprio eixo e volta à pose de repouso", () => {
		const { wheel, details, telemetry } = setup();
		const rest = wheel.quaternion.clone();
		details.update(telemetry, 0.2, 1 / 60);
		expect(wheel.quaternion.angleTo(rest)).toBeCloseTo(1.2);
		details.update(telemetry, 0, 1 / 60);
		expect(wheel.quaternion.angleTo(rest)).toBeCloseTo(0);
	});

	it("ponteiro fica na pose modelada em restValue e para no fim da escala", () => {
		const { speedometer } = GAUGES;
		expect(needleAngle(speedometer, speedometer.restValue)).toBe(0);
		expect(needleAngle(speedometer, 0)).toBeLessThan(0);
		expect(needleAngle(speedometer, 999)).toBe(needleAngle(speedometer, speedometer.max));
	});
});

describe("TireMarks", () => {
	it("traça trechos contínuos, com a largura da banda, e para sem deslize", () => {
		const marks = new TireMarks(1);
		const { geometry } = marks.mesh;
		marks.update(0, 0, 0, FLAT, 1, 0, 0);
		expect(geometry.drawRange.count).toBe(0);
		for (let x = 0.2; x <= 1.001; x += 0.2) marks.update(0, x, 0, FLAT, 1, 0, 1);
		const segments = geometry.drawRange.count / 6;
		expect(segments).toBe(3);

		const position = geometry.getAttribute("position");
		expect(Math.abs(position.getZ(0) - position.getZ(1))).toBeCloseTo(0.25);
		// fim do primeiro trecho = começo do segundo
		expect(position.getX(2)).toBeCloseTo(position.getX(4));

		marks.update(0, 1.2, 0, FLAT, 1, 0, 0);
		marks.update(0, 1.4, 0, FLAT, 1, 0, 0);
		expect(geometry.drawRange.count / 6).toBe(segments);
	});

	it("numa rampa atravessada, as duas bordas ficam coladas ao piso", () => {
		const marks = new TireMarks(1);
		const [riseX, riseZ] = [0.12, -0.06];
		const scale = 1 / Math.hypot(1, riseX, riseZ);
		const height = (x: number, z: number) => 5 + riseX * x + riseZ * z;
		const ground = (x: number, z: number): SurfaceSample => ({
			...FLAT,
			height: height(x, z),
			normal: { x: -riseX * scale, y: scale, z: -riseZ * scale },
		});
		for (let x = 0; x <= 1.001; x += 0.2) marks.update(0, x, 0.5 * x, ground(x, 0.5 * x), 1, 0, 1);
		const position = marks.mesh.geometry.getAttribute("position");
		const vertices = (marks.mesh.geometry.drawRange.count / 6) * 4;
		expect(vertices).toBeGreaterThan(8);
		for (let i = 0; i < vertices; i++) {
			const above = position.getY(i) - height(position.getX(i), position.getZ(i));
			expect(above).toBeCloseTo(0.006, 4);
		}
	});

	it("reposicionar o carro não risca o piso", () => {
		const marks = new TireMarks(1);
		marks.update(0, 0, 0, FLAT, 1, 0, 1);
		marks.update(0, 0.2, 0, FLAT, 1, 0, 1);
		const before = marks.mesh.geometry.drawRange.count;
		marks.update(0, 80, 40, FLAT, 1, 0, 1);
		expect(marks.mesh.geometry.drawRange.count).toBe(before);
	});
});

describe("TireSmoke", () => {
	it("só é desenhada enquanto há baforada viva", () => {
		const smoke = new TireSmoke();
		smoke.update(0.1);
		expect(smoke.mesh.visible).toBe(false);
		smoke.emit(0, 0, FLAT, 0, 0, 0, 0.3, 0);
		smoke.update(0.1);
		expect(smoke.mesh.visible).toBe(true);
		// a baforada mais longa dura 5,5 s (sorteada)
		smoke.update(5.6);
		expect(smoke.mesh.visible).toBe(false);
	});
});

describe("BrakeSparks", () => {
	it("somem depois de percorrer o alcance em relação ao carro", () => {
		const sparks = new BrakeSparks();
		const car = new THREE.Vector3(30, 0, 0);
		sparks.update(car, 0.1);
		expect(sparks.mesh.visible).toBe(false);
		// ficando 20 m/s para trás do carro, 2 m levam 0,1 s
		sparks.emit(0, 0.2, 0, FLAT, 10, 0, 0, 2);
		sparks.update(car, 0.08);
		expect(sparks.mesh.visible).toBe(true);
		sparks.update(car, 0.03);
		expect(sparks.mesh.visible).toBe(false);
	});
});
