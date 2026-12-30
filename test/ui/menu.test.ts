import { describe, expect, it } from "vitest";
import { createAssistSettings } from "../../src/vehicle/assists/DriverAssists";
import { createVehicleSettings, VehicleSettings } from "../../src/vehicle/VehicleSettings";
import { DRIVE_PRESETS, findPreset } from "../../src/ui/menu/drivePresets";
import { Box, findNeighbour } from "../../src/ui/menu/focusNavigation";

const box = (left: number, top: number, width: number, height = 40): Box => ({
	left,
	top,
	right: left + width,
	bottom: top + height,
});

describe("navegação do menu", () => {
	// três modos lado a lado, dois controles à direita e o botão principal embaixo
	const boxes = [
		box(0, 0, 300),
		box(310, 0, 300),
		box(620, 0, 300),
		box(520, 80, 200),
		box(700, 150, 54),
		box(500, 600, 250),
	];

	it("desce e sobe pela coluna mais alinhada, não pela mais perto na diagonal", () => {
		expect(findNeighbour(boxes, 1, "down")).toBe(3);
		expect(findNeighbour(boxes, 3, "down")).toBe(4);
		expect(findNeighbour(boxes, 4, "down")).toBe(5);
		expect(findNeighbour(boxes, 4, "up")).toBe(3);
	});

	it("para os lados fica na mesma linha, e na ponta não vai a lugar nenhum", () => {
		expect(findNeighbour(boxes, 0, "right")).toBe(1);
		expect(findNeighbour(boxes, 2, "right")).toBe(-1);
		expect(findNeighbour(boxes, 3, "left")).toBe(-1);
		expect(findNeighbour(boxes, 5, "down")).toBe(-1);
	});
});

describe("modos prontos da eletrônica", () => {
	it("o de rua é o carro de fábrica; combinação fora da lista não é nenhum", () => {
		expect(findPreset(createAssistSettings())).toBe(DRIVE_PRESETS[0]);
		expect(findPreset({ ...createAssistSettings(), abs: false })).toBeNull();
	});

	it("o câmbio é escolha à parte: não muda o modo pronto, nem o modo pronto o muda", () => {
		const manual: VehicleSettings = { ...createVehicleSettings(), transmission: "manual" };
		expect(findPreset(manual)).toBe(DRIVE_PRESETS[0]);
		for (const { settings } of DRIVE_PRESETS) expect({ ...manual, ...settings }.transmission).toBe("manual");
	});
});
