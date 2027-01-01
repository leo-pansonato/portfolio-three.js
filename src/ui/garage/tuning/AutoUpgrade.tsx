import { useEffect, useRef, useState } from "react";

import { STOCK_PARTS, uniformParts, VehicleParts } from "../../../data/vehicles/parts";
import type { Tuning } from "../../../data/vehicles/tuning";
import { upgradeTo } from "../../../game/garage/autoUpgrade";
import { classOf, PERFORMANCE_CLASSES, performanceIndex, PerformanceClass } from "../../../game/garage/performance";
import { useFigures } from "../../menu/garage/useFigures";
import type { MenuActions } from "../../menu/mountMenu";
import Tile from "./Tile";

const RACE_PARTS = uniformParts(3);

interface AutoUpgradeProps {
	vehicleId: string;
	actions: MenuActions;
	tuning: Tuning;
	/** Peças escolhidas até agora */
	parts: VehicleParts;
	onPlan(parts: VehicleParts): void;
}

/** Monta o carro para o topo de uma classe; o jogador ainda confere e paga */
export default function AutoUpgrade({ vehicleId, actions, tuning, parts, onPlan }: AutoUpgradeProps) {
	const weakest = useFigures(actions, { vehicleId, parts: STOCK_PARTS, tuning });
	const strongest = useFigures(actions, { vehicleId, parts: RACE_PARTS, tuning });
	const [searching, setSearching] = useState<PerformanceClass | null>(null);
	const [chosen, setChosen] = useState<{ name: PerformanceClass; parts: VehicleParts } | null>(null);
	const mounted = useRef(true);
	useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
		};
	}, []);

	if (!weakest || !strongest)
		return (
			<p className="tuning-hint" role="status">
				Medindo o carro…
			</p>
		);

	const names = PERFORMANCE_CLASSES.map(({ name }) => name);
	const reach = names.slice(
		names.indexOf(classOf(performanceIndex(weakest.lap))),
		names.indexOf(classOf(performanceIndex(strongest.lap))) + 1,
	);
	const choose = async (name: PerformanceClass) => {
		if (searching) return;
		setSearching(name);
		try {
			const found = await upgradeTo(name, async (tried) =>
				performanceIndex((await actions.measure(vehicleId, { parts: tried, tuning })).lap),
			);
			if (!mounted.current) return;
			setChosen({ name, parts: found });
			onPlan(found);
		} finally {
			if (mounted.current) setSearching(null);
		}
	};
	return (
		<>
			<p className="tuning-hint" role="status">
				{searching
					? `Procurando as peças da classe ${searching}…`
					: "Escolha a classe. As peças chegam o mais perto possível do topo dela."}
			</p>
			<div className="tuning-tiles" role="group" aria-label="Classe desejada">
				{reach.map((name, i) => (
					<Tile
						key={name}
						title={`Classe ${name}`}
						note={`Até ${PERFORMANCE_CLASSES[names.indexOf(name)].limit}`}
						pressed={chosen?.name === name && chosen.parts === parts}
						busy={searching !== null}
						autoFocus={i === 0}
						onClick={() => void choose(name)}
					/>
				))}
			</div>
		</>
	);
}
