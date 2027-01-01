/** Unidades que o jogador escolhe; a simulação e os dados guardados seguem no SI */
export interface UnitSettings {
	/** Também decide as distâncias: km e metros, ou milhas e pés */
	readonly speed: "kmh" | "mph";
	readonly temperature: "celsius" | "fahrenheit";
	readonly power: "cv" | "hp" | "kw";
	readonly torque: "kgfm" | "nm" | "lbft";
	/** Também mede a carga sobre cada roda */
	readonly weight: "kg" | "lb";
}

interface Unit {
	readonly label: string;
	/** Quantas destas cabem em uma unidade do SI */
	readonly scale: number;
	readonly offset?: number;
	/** Casas decimais */
	readonly digits?: number;
}

type UnitTable = { readonly [K in keyof UnitSettings]: Readonly<Record<UnitSettings[K], Unit>> };

/** A partir de m/s, °C, W, N·m e kg */
export const UNITS: UnitTable = {
	speed: { kmh: { label: "km/h", scale: 3.6 }, mph: { label: "mph", scale: 2.236936 } },
	temperature: { celsius: { label: "°C", scale: 1 }, fahrenheit: { label: "°F", scale: 1.8, offset: 32 } },
	power: {
		cv: { label: "cv", scale: 1 / 735.49875 },
		hp: { label: "hp", scale: 1 / 745.69987 },
		kw: { label: "kW", scale: 1e-3 },
	},
	torque: {
		kgfm: { label: "kgfm", scale: 1 / 9.80665, digits: 1 },
		nm: { label: "N·m", scale: 1 },
		lbft: { label: "lb·ft", scale: 0.7375621 },
	},
	weight: { kg: { label: "kg", scale: 1 }, lb: { label: "lb", scale: 2.2046226 } },
};

/** Distâncias pela unidade de velocidade: percurso, altura e curso da suspensão, a partir de metros */
const LENGTHS = {
	kmh: {
		road: { label: "km", scale: 1e-3, digits: 1 },
		place: { label: "m", scale: 1 },
		travel: { label: "mm", scale: 1000 },
	},
	mph: {
		road: { label: "mi", scale: 1 / 1609.344, digits: 1 },
		place: { label: "ft", scale: 3.28084 },
		travel: { label: "pol", scale: 39.37008, digits: 1 },
	},
} as const satisfies Record<UnitSettings["speed"], Record<string, Unit>>;

export const METRIC_UNITS: UnitSettings = {
	speed: "kmh",
	temperature: "celsius",
	power: "cv",
	torque: "kgfm",
	weight: "kg",
};

export const IMPERIAL_UNITS: UnitSettings = {
	speed: "mph",
	temperature: "fahrenheit",
	power: "hp",
	torque: "lbft",
	weight: "lb",
};

/** Número com vírgula decimal; o que arredonda para zero perde o sinal */
export function decimal(value: number, digits = 0): string {
	const text = Math.abs(value).toFixed(digits);
	return (value < 0 && Number(text) !== 0 ? "−" : "") + text.replace(".", ",");
}

/** O espaço entre número e unidade não quebra a linha */
function withUnit(value: number, { label, scale, offset = 0, digits = 0 }: Unit): string {
	return `${decimal(value * scale + offset, digits)}\u00a0${label}`;
}

/** Valor do SI (m/s, °C, W, N·m ou kg) na unidade escolhida */
export function formatQuantity<K extends keyof UnitSettings>(kind: K, value: number, units: UnitSettings): string {
	return withUnit(value, UNITS[kind][units[kind]]);
}

/** Pressão do pneu: bar com a velocidade em km/h, libras em mph */
export function formatPressure(bar: number, { speed }: UnitSettings): string {
	return speed === "mph" ? `${decimal(bar * 14.5038, 1)}\u00a0psi` : `${decimal(bar, 1)}\u00a0bar`;
}

/** @param meters distância (m): `road` = percurso, `place` = posição e altura, `travel` = curso da suspensão */
export function formatLength(kind: keyof (typeof LENGTHS)["kmh"], meters: number, units: UnitSettings): string {
	return withUnit(meters, LENGTHS[units.speed][kind]);
}
