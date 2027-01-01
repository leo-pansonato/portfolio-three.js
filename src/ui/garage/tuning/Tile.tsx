import type { ReactNode } from "react";

interface TileProps {
	title: string;
	note?: ReactNode;
	/** Traço em 32 × 32 */
	icon?: string;
	pressed?: boolean;
	disabled?: boolean;
	children?: ReactNode;
	onClick(): void;
}

/** Cartão inclinado de uma escolha */
export default function Tile({ title, note, icon, pressed, disabled, children, onClick }: TileProps) {
	return (
		<button
			type="button"
			className="tuning-tile"
			data-nav
			aria-pressed={pressed}
			disabled={disabled}
			onClick={onClick}
		>
			{icon && (
				<svg viewBox="0 0 32 32" aria-hidden>
					<path d={icon} />
				</svg>
			)}
			{children}
			<b>{title}</b>
			<small>{note}</small>
		</button>
	);
}
