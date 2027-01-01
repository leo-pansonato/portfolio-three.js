import type { VehicleParts } from "../../../data/vehicles/parts";
import { performanceIndex } from "../../../game/garage/performance";
import ClassBadge from "../../ClassBadge";
import type { MenuActions } from "../mountMenu";
import { useFigures } from "./useFigures";

/** Selo de um carro com estas peças, medido ao aparecer */
export default function CarClass({
	actions,
	...build
}: {
	actions: MenuActions;
	vehicleId: string;
	parts: VehicleParts;
}) {
	const figures = useFigures(actions, build);
	return <ClassBadge index={figures && performanceIndex(figures.lap)} />;
}
