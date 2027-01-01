import type { VehicleParts } from "../../../data/vehicles/parts";
import type { VehicleFigures } from "../../../game/garage/figures";
import { classOf, performanceIndex } from "../../../game/garage/performance";
import type { MenuActions } from "../mountMenu";
import { useFigures } from "./useFigures";

/** Selo com a letra e o número do carro, na cor da classe; cinza enquanto é medido */
export default function ClassBadge({ figures }: { figures: VehicleFigures | null }) {
	const index = figures && performanceIndex(figures.lap);
	const name = index === null ? null : classOf(index);
	return (
		<span
			className="class-badge"
			data-class={name}
			role="img"
			aria-label={name ? `Classe ${name}, ${index}` : "Medindo"}
		>
			<b>{name}</b>
			<span>{index}</span>
		</span>
	);
}

/** Selo de um carro com estas peças, medido ao aparecer */
export function CarClass({ actions, ...build }: { actions: MenuActions; vehicleId: string; parts: VehicleParts }) {
	return <ClassBadge figures={useFigures(actions, build)} />;
}
