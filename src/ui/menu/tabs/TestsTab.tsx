import { useSyncExternalStore } from "react";

import type { VehicleDefinition } from "../../../data/vehicles";
import { PART_KINDS, PART_LEVELS, PartKind, PartLevel, uniformParts } from "../../../data/vehicles/parts";
import type ProgressStore from "../../../persistence/ProgressStore";
import { Choice, SkewButton, Toggle } from "../controls";
import type { MenuActions } from "../mountMenu";
import { TabProps } from "./TabProps";

const LEVEL_NAMES = ["Original", "Rua", "Esportivo", "Corrida"];
const LEVELS = PART_LEVELS.map((level) => ({ value: String(level), label: LEVEL_NAMES[level] }));

const PARTS: Readonly<Record<PartKind, { label: string; hint: string }>> = {
	tires: { label: "Pneus", hint: "Mais aderência. Os de corrida escorregam na areia" },
	engine: { label: "Motor", hint: "Mais potência e velocidade máxima" },
	transmission: { label: "Câmbio", hint: "Trocas de marcha mais rápidas" },
	brakes: { label: "Freios", hint: "Resistem mais ao calor" },
	suspension: { label: "Suspensão", hint: "Mais firme e mais baixa" },
	weight: { label: "Redução de peso", hint: "Acelera, freia e faz curvas melhor" },
	aerodynamics: { label: "Aerodinâmica", hint: "Mais estabilidade em alta velocidade, menos velocidade máxima" },
};

interface TestsTabProps extends TabProps {
	vehicleId: string;
	vehicle: Readonly<VehicleDefinition>;
	progress: ProgressStore;
	actions: MenuActions;
}

/** O que já está no jogo mas ainda não tem lugar próprio nele, pronto para experimentar */
export default function TestsTab({ settings, state, vehicleId, vehicle, progress, actions }: TestsTabProps) {
	const parts = state.tests.parts[vehicleId];
	const { credits } = useSyncExternalStore(progress.subscribe, progress.getState).progress;
	return (
		<>
			<h2>Peças do {vehicle.name}</h2>
			<p className="menu-lead">Recursos em desenvolvimento, para experimentar antes de chegarem ao jogo.</p>
			<div className="menu-presets">
				{PART_LEVELS.map((level) => (
					<SkewButton
						key={level}
						className="menu-preset"
						pressed={PART_KINDS.every((kind) => parts[kind] === level)}
						onClick={() => settings.setTestParts(vehicleId, uniformParts(level))}
					>
						{LEVEL_NAMES[level]}
					</SkewButton>
				))}
			</div>
			<div className="menu-columns">
				<div className="menu-rows menu-rows--compact">
					{PART_KINDS.map((kind) => (
						<Choice
							key={kind}
							{...PARTS[kind]}
							value={String(parts[kind])}
							options={LEVELS}
							onChange={(level) =>
								settings.setTestParts(vehicleId, { [kind]: Number(level) as PartLevel })
							}
						/>
					))}
				</div>
				<aside className="menu-aside menu-tests">
					<h3>Atalhos</h3>
					<SkewButton onClick={actions.heatBrakes}>Superaquecer freios</SkewButton>
					<SkewButton onClick={actions.placeBarrier}>Muro ao lado do carro</SkewButton>
					<SkewButton onClick={actions.switchTrack}>
						{actions.onTestTrack ? "Voltar ao pátio" : "Ir para a pista de testes"}
					</SkewButton>
					<SkewButton onClick={() => actions.earnCredits(1000)}>Ganhar 1.000 créditos</SkewButton>
					<small>Saldo: {credits.toLocaleString("pt-BR")}</small>
					{actions.developer && (
						<>
							<SkewButton onClick={actions.exportPerformance}>Exportar medição</SkewButton>
							<Toggle
								label="Linhas de depuração"
								value={state.tests.debugLines}
								onChange={(debugLines) => settings.set("tests", { debugLines })}
							/>
						</>
					)}
				</aside>
			</div>
		</>
	);
}
