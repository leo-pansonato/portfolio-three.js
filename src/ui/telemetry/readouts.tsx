import { createContext, RefObject, useContext, useEffect, useRef } from "react";

import TelemetryFeed, { TelemetrySource } from "./TelemetryFeed";

export const FeedContext = createContext(new TelemetryFeed());

/** Números a 10 por segundo: mais rápido não se lê */
const TEXT_INTERVAL = 0.1;

/** Referência de um elemento que `paint` atualiza a cada `interval` s (0 = todo quadro), fora do React */
export function useReadout<T extends Element>(
	paint: (element: T, source: Readonly<TelemetrySource>) => void,
	interval = 0,
): RefObject<T | null> {
	const feed = useContext(FeedContext);
	const ref = useRef<T>(null);
	useEffect(
		() =>
			feed.subscribe((source) => {
				if (ref.current) paint(ref.current, source);
			}, interval),
		[feed, paint, interval],
	);
	return ref;
}

export interface FieldProps {
	label: string;
	read(source: Readonly<TelemetrySource>): string;
	/** Realça o valor: um sistema agindo ou um limite passado */
	alert?(source: Readonly<TelemetrySource>): boolean;
	large?: boolean;
	/** Ocupa a linha inteira do bloco */
	wide?: boolean;
}

/** Etiqueta com o valor embaixo */
export function Field({ label, read, alert, large, wide }: FieldProps) {
	const ref = useReadout<HTMLElement>((element, source) => {
		const text = read(source);
		if (element.textContent !== text) element.textContent = text;
		if (alert) element.toggleAttribute("data-alert", alert(source));
	}, TEXT_INTERVAL);
	return (
		<div className="tele-field" data-large={large || undefined} data-wide={large || wide || undefined}>
			<span className="tele-label">{label}</span>
			<b ref={ref} />
		</div>
	);
}

/** Bloco de campos entre linhas finas */
export function Block({ fields }: { fields: readonly FieldProps[] }) {
	return (
		<div className="tele-block tele-block--fields">
			{fields.map((field) => (
				<Field key={field.label} {...field} />
			))}
		</div>
	);
}
