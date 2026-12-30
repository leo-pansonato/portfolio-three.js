import type { PostQuality } from "../../../render/PostProcessing";
import { Choice, Toggle } from "../controls";
import { TabProps } from "./TabProps";

const QUALITIES: { value: PostQuality; label: string }[] = [
	{ value: "baixa", label: "Baixa" },
	{ value: "media", label: "Média" },
	{ value: "alta", label: "Alta" },
];

const DETAILS: Record<PostQuality, { summary: string; edges: string; glow: string; shadows: string }> = {
	baixa: {
		summary: "Para placas integradas e notebooks. Não passa da resolução básica da tela.",
		edges: "filtro leve",
		glow: "sem",
		shadows: "simples",
	},
	media: {
		summary: "A imagem completa do jogo. Boa para a maioria das placas dedicadas.",
		edges: "4 amostras",
		glow: "com",
		shadows: "detalhadas",
	},
	alta: {
		summary: "Como a média, com um segundo tratamento nas bordas.",
		edges: "4 amostras e filtro",
		glow: "com",
		shadows: "detalhadas",
	},
};

export default function GraphicsTab({ settings, state }: TabProps) {
	const { quality, adaptiveResolution } = state.graphics;
	const details = DETAILS[quality];
	return (
		<>
			<h2>Imagem</h2>
			<div className="menu-columns">
				<div className="menu-rows">
					<Choice
						label="Qualidade"
						hint="Troca na hora, sem recarregar"
						value={quality}
						options={QUALITIES}
						onChange={(next) => settings.set("graphics", { quality: next })}
					/>
					<Toggle
						label="Resolução automática"
						hint="Baixa a resolução se o jogo não chegar a 60 quadros por segundo"
						value={adaptiveResolution}
						onChange={(next) => settings.set("graphics", { adaptiveResolution: next })}
					/>
				</div>
				<aside className="menu-aside">
					<h3>{QUALITIES.find((option) => option.value === quality)!.label}</h3>
					<p>{details.summary}</p>
					<dl>
						<dt>Bordas</dt>
						<dd>{details.edges}</dd>
						<dt>Brilho do sol e das luzes</dt>
						<dd>{details.glow}</dd>
						<dt>Sombras</dt>
						<dd>{details.shadows}</dd>
					</dl>
				</aside>
			</div>
		</>
	);
}
