import { PAD, PadFamily } from "../../input/padLayout";

type Names = Readonly<Record<number, string>>;

const COMMON: Names = {
	[PAD.l3]: "L3",
	[PAD.r3]: "R3",
	[PAD.up]: "Direcional ↑",
	[PAD.down]: "Direcional ↓",
	[PAD.left]: "Direcional ←",
	[PAD.right]: "Direcional →",
};
const SONY: Names = {
	...COMMON,
	[PAD.south]: "Cruz",
	[PAD.east]: "Círculo",
	[PAD.west]: "Quadrado",
	[PAD.north]: "Triângulo",
	[PAD.l1]: "L1",
	[PAD.r1]: "R1",
	[PAD.l2]: "L2",
	[PAD.r2]: "R2",
	[PAD.select]: "Create/Share",
	[PAD.start]: "Options",
};
const XBOX: Names = {
	...COMMON,
	[PAD.south]: "A",
	[PAD.east]: "B",
	[PAD.west]: "X",
	[PAD.north]: "Y",
	[PAD.l1]: "LB",
	[PAD.r1]: "RB",
	[PAD.l2]: "LT",
	[PAD.r2]: "RT",
	[PAD.select]: "View",
	[PAD.start]: "Menu",
};
const NINTENDO: Names = {
	...COMMON,
	[PAD.south]: "B",
	[PAD.east]: "A",
	[PAD.west]: "Y",
	[PAD.north]: "X",
	[PAD.l1]: "L",
	[PAD.r1]: "R",
	[PAD.l2]: "ZL",
	[PAD.r2]: "ZR",
	[PAD.select]: "−",
	[PAD.start]: "+",
};
const GENERIC: Names = {
	...COMMON,
	[PAD.south]: "Botão de baixo",
	[PAD.east]: "Botão da direita",
	[PAD.west]: "Botão da esquerda",
	[PAD.north]: "Botão de cima",
	[PAD.l1]: "L1",
	[PAD.r1]: "R1",
	[PAD.l2]: "L2",
	[PAD.r2]: "R2",
	[PAD.select]: "Select",
	[PAD.start]: "Start",
};

const NAMES: Readonly<Record<PadFamily, Names>> = {
	playstation: SONY,
	xbox: XBOX,
	nintendo: NINTENDO,
	generic: GENERIC,
};

/** Nome do botão no controle que o jogador tem */
export function padButtonName(button: number, family: PadFamily): string {
	return NAMES[family][button] ?? "—";
}

/** Traços das formas, em 24 × 24 */
const SHAPES: Names = {
	[PAD.south]: "M8 8l8 8M16 8l-8 8",
	[PAD.east]: "M12 7.2a4.8 4.8 0 1 1 0 9.6 4.8 4.8 0 0 1 0-9.6z",
	[PAD.west]: "M7.8 7.8h8.4v8.4H7.8z",
	[PAD.north]: "M12 7l5 8.6H7z",
};
/** Centro dos quatro botões no desenho por posição */
const DIAMOND: Readonly<Record<number, readonly [number, number]>> = {
	[PAD.south]: [12, 17.5],
	[PAD.east]: [17.5, 12],
	[PAD.west]: [6.5, 12],
	[PAD.north]: [12, 6.5],
};
const FACE = [PAD.south, PAD.east, PAD.west, PAD.north] as const;
const CROSS = "M9.5 3.5h5v6h6v5h-6v6h-5v-6h-6v-5h6z";
/** Braço de cada direção na cruz */
const ARMS: Names = {
	[PAD.up]: "M9.5 3.5h5v6h-5z",
	[PAD.down]: "M9.5 14.5h5v6h-5z",
	[PAD.left]: "M3.5 9.5h6v5h-6z",
	[PAD.right]: "M14.5 9.5h6v5h-6z",
};

/** Símbolo de um ou mais botões do direcional */
export function DpadGlyph({ buttons }: { buttons: readonly number[] }) {
	return (
		<svg className="prompt-glyph" viewBox="0 0 24 24" aria-hidden>
			<path className="prompt-cross" d={CROSS} />
			{buttons.map((button) => (
				<path key={button} className="prompt-arm" d={ARMS[button]} />
			))}
		</svg>
	);
}

/** Analógico; `press` desenha o clique dele */
export function StickGlyph({ side, press }: { side: "L" | "R"; press?: boolean }) {
	return (
		<svg className="prompt-glyph" viewBox="0 0 24 24" aria-hidden>
			<circle className="prompt-ring" cx="12" cy="12" r="9.5" />
			<circle className={press ? "prompt-dot" : "prompt-ring"} cx="12" cy="12" r="6" />
			<text x="12" y="12" className={press ? "prompt-letter prompt-letter--on" : "prompt-letter"}>
				{side}
			</text>
		</svg>
	);
}

/** Botão como aparece no controle do jogador: forma, letra ou, num genérico, a posição */
export default function PadGlyph({ button, family }: { button: number; family: PadFamily }) {
	const name = padButtonName(button, family);
	if (button in ARMS) return <DpadGlyph buttons={[button]} />;
	if (button === PAD.l3 || button === PAD.r3) return <StickGlyph press side={button === PAD.l3 ? "L" : "R"} />;
	if (!(button in DIAMOND)) return <span className="prompt-cap">{name}</span>;
	if (family === "generic") {
		return (
			<svg className="prompt-glyph" viewBox="0 0 24 24" aria-hidden>
				{FACE.map((other) => {
					const [cx, cy] = DIAMOND[other];
					return (
						<circle
							key={other}
							className={other === button ? "prompt-dot" : "prompt-ring"}
							{...{ cx, cy }}
							r="3.6"
						/>
					);
				})}
			</svg>
		);
	}
	return (
		<svg className="prompt-glyph" viewBox="0 0 24 24" aria-hidden>
			<circle className="prompt-ring" cx="12" cy="12" r="10.5" />
			{family === "playstation" ? (
				<path className="prompt-shape" d={SHAPES[button]} />
			) : (
				<text x="12" y="12" className="prompt-letter">
					{name}
				</text>
			)}
		</svg>
	);
}
