import { useEffect, useState } from "react";

import type { ImageCost } from "../../../managers/PerformanceManager";
import {
	ANTIALIASING,
	GRAPHICS_PRESET_IDS,
	GRAPHICS_PRESETS,
	GraphicsDetail,
	GraphicsPreset,
	MOTION_BLUR,
	presetOf,
	REFLECTIONS,
	SHADOW_DISTANCES,
	SHADOW_LEVELS,
	TEXTURE_FILTERS,
	TEXTURE_LEVELS,
	VEGETATION_LEVELS,
} from "../../../render/graphicsOptions";
import { BRIGHTNESS_RANGE, FRAME_LIMITS, RESOLUTION_RANGE } from "../../../settings/settings";
import { Action, Choice, Range, SkewButton, Toggle } from "../controls";
import type { MenuActions } from "../mountMenu";
import { TabProps } from "./TabProps";

const PRESETS: Readonly<Record<GraphicsPreset, { name: string; hint: string }>> = {
	baixa: { name: "Baixa", hint: "Mais quadros" },
	media: { name: "Média", hint: "Recomendada" },
	alta: { name: "Alta", hint: "Mais nitidez" },
	ultra: { name: "Ultra", hint: "Placas potentes" },
};

/** Itens de vários níveis, na ordem do menu */
const DETAILS = [
	{
		key: "textures",
		label: "Texturas",
		hint: "Nitidez do piso e do cenário. Pesa na memória de vídeo",
		levels: TEXTURE_LEVELS,
	},
	{
		key: "filter",
		label: "Filtro de texturas",
		hint: "Mantém o chão nítido ao longe. Pesa pouco",
		levels: TEXTURE_FILTERS,
	},
	{
		key: "vegetation",
		label: "Vegetação",
		hint: "Quantidade e distância de árvores e capim nas estradas",
		levels: VEGETATION_LEVELS,
	},
	{
		key: "shadows",
		label: "Qualidade das sombras",
		hint: "Contorno mais definido. Pesa na placa de vídeo",
		levels: SHADOW_LEVELS,
	},
	{
		key: "shadowDistance",
		label: "Distância das sombras",
		hint: "Até onde os objetos fazem sombra",
		levels: SHADOW_DISTANCES,
	},
	{
		key: "antialiasing",
		label: "Suavização de bordas",
		hint: "Reduz o serrilhado. MSAA é o mais limpo e o mais pesado",
		levels: ANTIALIASING,
	},
	{
		key: "motionBlur",
		label: "Desfoque de movimento",
		hint: "Rastro na pista e nas rodas em velocidade",
		levels: MOTION_BLUR,
	},
	{
		key: "reflections",
		label: "Reflexos no piso",
		hint: "Os carros refletidos no chão da garagem",
		levels: REFLECTIONS,
	},
] as const;

const percent = (value: number) => `${value}%`;
/** Espera depois de uma mudança para medir (ms): arrastar uma barra não mede a cada passo */
const MEASURE_DELAY = 300;
/** Tempo de um quadro a 60 por segundo (ms) */
const FRAME_60 = 1000 / 60;

interface VideoTabProps extends TabProps {
	actions: MenuActions;
}

/** Nível pronto ou cada item da imagem, com o custo medido na hora */
export default function VideoTab({ settings, state, actions }: VideoTabProps) {
	const { graphics } = state;
	const [cost, setCost] = useState<ImageCost | null>(null);
	useEffect(() => {
		let current = true;
		const timer = setTimeout(
			() => void actions.measureImage().then((measured) => current && setCost(measured)),
			MEASURE_DELAY,
		);
		return () => {
			current = false;
			clearTimeout(timer);
		};
	}, [graphics, actions]);

	const change = (part: Partial<GraphicsDetail>) => {
		const detail = { ...graphics.detail, ...part };
		settings.set("graphics", { detail, quality: presetOf(detail) });
	};
	return (
		<>
			<h2>Vídeo</h2>
			<div className="menu-columns">
				<div>
					<div className="menu-presets" role="group" aria-label="Qualidade gráfica">
						{GRAPHICS_PRESET_IDS.map((id) => (
							<SkewButton
								key={id}
								className="menu-preset"
								pressed={graphics.quality === id}
								onClick={() => settings.set("graphics", { quality: id, detail: GRAPHICS_PRESETS[id] })}
							>
								{PRESETS[id].name}
								<small>{PRESETS[id].hint}</small>
							</SkewButton>
						))}
					</div>
					<div className="menu-rows menu-rows--compact">
						{DETAILS.map(({ key, label, hint, levels }) => (
							<Choice<string>
								key={key}
								label={label}
								hint={hint}
								value={graphics.detail[key]}
								options={Object.entries(levels).map(([value, { name }]) => ({ value, label: name }))}
								onChange={(value) => change({ [key]: value })}
							/>
						))}
						<Toggle
							label="Brilho das luzes"
							hint="Halo suave no sol e nas lanternas"
							value={graphics.detail.bloom}
							onChange={(bloom) => change({ bloom })}
						/>
						{window.devicePixelRatio > 1 && (
							<Toggle
								label="Alta densidade"
								hint="Usa todos os pixels da sua tela"
								value={graphics.detail.highDensity}
								onChange={(highDensity) => change({ highDensity })}
							/>
						)}
					</div>
					<h2>Tela</h2>
					<div className="menu-rows menu-rows--compact">
						<Range
							label="Resolução"
							hint="Abaixo de 100% ganha desempenho; acima, nitidez"
							min={RESOLUTION_RANGE[0] * 100}
							max={RESOLUTION_RANGE[1] * 100}
							step={5}
							value={Math.round(graphics.resolutionScale * 100)}
							format={percent}
							onChange={(value) => settings.set("graphics", { resolutionScale: value / 100 })}
						/>
						<Toggle
							label="Resolução automática"
							hint="Reduz a resolução se for preciso para manter 60 quadros por segundo"
							value={graphics.adaptiveResolution}
							onChange={(adaptiveResolution) => settings.set("graphics", { adaptiveResolution })}
						/>
						<Choice
							label="Limite de quadros"
							hint="Menos quadros economizam energia e aquecem menos"
							value={String(graphics.frameLimit)}
							options={FRAME_LIMITS.map((limit) => ({
								value: String(limit),
								label: limit === 0 ? "Sem limite" : `${limit} por segundo`,
							}))}
							onChange={(limit) => settings.set("graphics", { frameLimit: Number(limit) })}
						/>
						<Range
							label="Luminosidade"
							min={BRIGHTNESS_RANGE[0] * 100}
							max={BRIGHTNESS_RANGE[1] * 100}
							step={5}
							value={Math.round(graphics.brightness * 100)}
							format={percent}
							onChange={(value) => settings.set("graphics", { brightness: value / 100 })}
						/>
						<Action
							label="Jogo lento?"
							hint="Dirija por 50 segundos: o jogo desliga uma parte por vez e mostra qual pesa"
							button="Testar"
							onClick={actions.findSlowness}
						/>
					</div>
					{actions.developer && (
						<>
							<h2>Desenvolvimento</h2>
							<div className="menu-rows menu-rows--compact">
								<Action
									label="Medição de desempenho"
									hint="Baixa a última medição da telemetria"
									button="Exportar"
									onClick={actions.exportPerformance}
								/>
								<Toggle
									label="Linhas de depuração"
									value={state.tests.debugLines}
									onChange={(debugLines) => settings.set("tests", { debugLines })}
								/>
							</div>
						</>
					)}
				</div>
				<CostCard
					name={graphics.quality === "personalizada" ? "Personalizada" : PRESETS[graphics.quality].name}
					cost={cost}
				/>
			</div>
		</>
	);
}

function CostCard({ name, cost }: { name: string; cost: ImageCost | null }) {
	const gpu = cost?.gpu ?? null;
	const use = gpu === null ? null : gpu / FRAME_60;
	return (
		<aside className="menu-aside">
			<h3>{name}</h3>
			<p>Medido agora neste aparelho, com a cena atrás do menu. Dirigindo, o custo varia.</p>
			<dl>
				<div>
					<dt>Resolução</dt>
					<dd>{cost ? cost.resolution.join(" × ") : "—"}</dd>
				</div>
				<div>
					<dt>Placa de vídeo</dt>
					<dd>{gpu === null ? "—" : `${gpu.toFixed(1).replace(".", ",")} ms`}</dd>
				</div>
				<div>
					<dt>Uso a 60 quadros</dt>
					<dd>{use === null ? "—" : `${Math.round(use * 100)}%`}</dd>
				</div>
			</dl>
			{cost && gpu === null && <p>Este navegador não informa o tempo da placa de vídeo.</p>}
			{use !== null && use > 0.9 && (
				<p>Pesado para esta placa. Comece reduzindo a suavização de bordas e as sombras.</p>
			)}
		</aside>
	);
}
