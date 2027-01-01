import { performanceIndex } from "../../../game/garage/performance";
import ClassBadge from "../../ClassBadge";
import type { MenuActions } from "../mountMenu";
import { CarBuild, useFigures } from "./useFigures";

/** Selo de um carro montado assim, medido ao aparecer */
export default function CarClass({ actions, ...build }: CarBuild & { actions: MenuActions }) {
	const figures = useFigures(actions, build);
	return <ClassBadge index={figures && performanceIndex(figures.lap)} />;
}
