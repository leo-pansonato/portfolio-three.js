import "./classBadge.css";

import { classOf } from "../game/garage/performance";

interface ClassBadgeProps {
	/** Índice de desempenho; null = sem classe */
	index: number | null;
	/** O que dizer no lugar da classe quando não há índice */
	missing?: string;
}

/** Selo com a letra e o número do carro, na cor da classe; cinza sem o índice */
export default function ClassBadge({ index, missing = "Medindo" }: ClassBadgeProps) {
	const name = index === null ? null : classOf(index);
	return (
		<span
			className="class-badge"
			data-class={name}
			role="img"
			aria-label={name ? `Classe ${name}, ${index}` : missing}
		>
			<b>{name}</b>
			<span>{index}</span>
		</span>
	);
}
