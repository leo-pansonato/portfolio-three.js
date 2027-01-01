import { CSSProperties, KeyboardEvent, ReactNode, useId } from "react";

interface RowProps {
	label: string;
	hint?: string;
	/** Texto curto ao lado do controle */
	note?: string;
	labelId: string;
	children: ReactNode;
}

function Row({ label, hint, note, labelId, children }: RowProps) {
	return (
		<div className="menu-row">
			<span className="menu-row__text">
				<b id={labelId}>{label}</b>
				{hint && <small>{hint}</small>}
			</span>
			{note && <span className="menu-row__note">{note}</span>}
			{children}
		</div>
	);
}

interface FieldProps<T> {
	label: string;
	hint?: string;
	value: T;
	onChange(value: T): void;
}

/** Interruptor liga/desliga */
export function Toggle({ value, onChange, ...row }: FieldProps<boolean>) {
	const id = useId();
	return (
		<Row {...row} labelId={id}>
			<button
				type="button"
				role="switch"
				className="menu-toggle"
				data-nav
				aria-checked={value}
				aria-labelledby={id}
				onClick={() => onChange(!value)}
			/>
		</Row>
	);
}

interface ChoiceProps<T extends string> extends FieldProps<T> {
	options: readonly { value: T; label: string }[];
	note?: string;
}

/** Seletor com setas; para os lados troca a opção, e confirmar avança */
export function Choice<T extends string>({ value, onChange, options, ...row }: ChoiceProps<T>) {
	const id = useId();
	const index = options.findIndex((option) => option.value === value);
	const move = (step: number) => onChange(options[(index + step + options.length) % options.length].value);
	const onKeyDown = (event: KeyboardEvent) => {
		if (event.key !== "Enter" && event.key !== " ") return;
		event.preventDefault();
		move(1);
	};
	return (
		<Row {...row} labelId={id}>
			<div
				role="spinbutton"
				className="menu-choice"
				tabIndex={0}
				data-nav
				aria-labelledby={id}
				aria-valuenow={index + 1}
				aria-valuemin={1}
				aria-valuemax={options.length}
				aria-valuetext={options[index].label}
				onKeyDown={onKeyDown}
			>
				<button type="button" tabIndex={-1} data-step="-1" aria-label="Anterior" onClick={() => move(-1)}>
					<Chevron />
				</button>
				<span className="menu-choice__value">{options[index].label}</span>
				<button type="button" tabIndex={-1} data-step="1" aria-label="Próximo" onClick={() => move(1)}>
					<Chevron />
				</button>
				<span className="menu-choice__marks" aria-hidden>
					{options.map((option, i) => (
						<i key={option.value} data-on={i === index || undefined} />
					))}
				</span>
			</div>
		</Row>
	);
}

interface RangeProps extends FieldProps<number> {
	min: number;
	max: number;
	step: number;
	/** Texto do valor */
	format(value: number): string;
}

/** Barra deslizante */
export function Range({ value, onChange, min, max, step, format, ...row }: RangeProps) {
	const id = useId();
	const fill = { "--fill": (value - min) / (max - min) } as CSSProperties;
	return (
		<Row {...row} labelId={id}>
			<span className="menu-range" style={fill}>
				<input
					type="range"
					data-nav
					min={min}
					max={max}
					step={step}
					value={value}
					aria-labelledby={id}
					aria-valuetext={format(value)}
					onChange={(event) => onChange(event.target.valueAsNumber)}
				/>
				<output>{format(value)}</output>
			</span>
		</Row>
	);
}

interface ActionProps {
	label: string;
	hint?: string;
	button: string;
	onClick(): void;
}

/** Linha com um botão */
export function Action({ label, hint, button, onClick }: ActionProps) {
	return (
		<Row label={label} hint={hint} labelId={useId()}>
			<SkewButton onClick={onClick}>{button}</SkewButton>
		</Row>
	);
}

interface SkewButtonProps {
	children: ReactNode;
	className?: string;
	pressed?: boolean;
	onClick(): void;
}

/** Botão de texto em paralelogramo */
export function SkewButton({ children, className = "", pressed, onClick }: SkewButtonProps) {
	return (
		<button type="button" className={`menu-skew ${className}`} data-nav aria-pressed={pressed} onClick={onClick}>
			{children}
		</button>
	);
}

function Chevron() {
	return (
		<svg viewBox="0 0 10 16" aria-hidden>
			<path d="M8 2 2 8l6 6" />
		</svg>
	);
}
