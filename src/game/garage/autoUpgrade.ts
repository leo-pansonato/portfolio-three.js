import { PartKind, PartLevel, STOCK_PARTS, VehicleParts } from "../../data/vehicles/parts";
import { PERFORMANCE_CLASSES, PerformanceClass } from "./performance";

/** Ordem de montagem dentro de cada nível: primeiro o que mais rende por crédito */
const ORDER: readonly PartKind[] = [
	"tires",
	"exhaust",
	"turbo",
	"engine",
	"weight",
	"differential",
	"transmission",
	"frontAero",
	"rearAero",
	"suspension",
	"frontBar",
	"rearBar",
	"brakes",
];

/** Montagens da mais fraca à mais forte, cada uma com uma peça a mais que a anterior */
const STEPS: readonly VehicleParts[] = buildSteps();

function buildSteps(): VehicleParts[] {
	const steps = [STOCK_PARTS];
	for (const level of [1, 2, 3] as const satisfies readonly PartLevel[])
		for (const kind of ORDER) steps.push({ ...steps[steps.length - 1], [kind]: level });
	return steps;
}

/**
 * Peças que levam o carro o mais perto possível do topo de uma classe, sem passar dele. São cerca de seis medições.
 * @param indexOf mede o índice do carro com estas peças
 */
export async function upgradeTo(
	name: PerformanceClass,
	indexOf: (parts: VehicleParts) => Promise<number>,
): Promise<VehicleParts> {
	const { limit } = PERFORMANCE_CLASSES.find((other) => other.name === name)!;
	// a última que cabe: freios e suspensão tiram no máximo uns pontos, e a busca ainda acerta
	let fits = 0;
	let passes = STEPS.length;
	while (passes - fits > 1) {
		const middle = Math.floor((fits + passes) / 2);
		if ((await indexOf(STEPS[middle])) <= limit) fits = middle;
		else passes = middle;
	}
	return STEPS[fits];
}
