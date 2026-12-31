import { useSyncExternalStore } from "react";

import type { VehicleDefinition } from "../../../data/vehicles";
import { PART_KINDS, PART_LEVELS, PartKind, PartLevel, uniformParts } from "../../../data/vehicles/parts";
import type ProgressStore from "../../../persistence/ProgressStore";
import { Choice, SkewButton, Toggle } from "../controls";
import type { MenuActions } from "../mountMenu";
import { TabProps } from "./TabProps";

const LEVEL_NAMES = ["Fábrica", "Rua", "Esporte", "Pista"];
const LEVELS = PART_LEVELS.map((level) => ({ value: String(level), label: LEVEL_NAMES[level] }));

const PARTS: Readonly<Record<PartKind, { label: string; hint: string }>> = {
	tires: { label: "Pneus", hint: "Mais aderência; o de pista escorrega na areia" },
	engine: { label: "Motor", hint: "Mais torque e velocidade final; pesa na frente" },
	transmission: { label: "Câmbio", hint: "Trocas mais rápidas e menos perda" },
	brakes: { label: "Freios", hint: "Aguentam mais calor em freadas seguidas" },
	suspension: { label: "Suspensão", hint: "Mais firme e mais baixa" },
	weight: { label: "Alívio de peso", hint: "Carro mais leve" },
	aerodynamics: { label: "Aerodinâmica", hint: "Cola no chão em alta; perde em reta" },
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
			<h2>Testar peças no {vehicle.name}</h2>
			<div className="menu-presets menu-presets--four">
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
					<h3>Experimentar</h3>
					<p>As peças entram ao continuar. F2 abre a telemetria, para ver o efeito de cada uma.</p>
					<SkewButton onClick={actions.heatBrakes}>Freios no limite</SkewButton>
					<SkewButton onClick={actions.switchTrack}>
						{actions.onTestTrack ? "Voltar ao pátio" : "Pista com relevo"}
					</SkewButton>
					<SkewButton onClick={() => actions.earnCredits(1000)}>+1.000 créditos</SkewButton>
					<small>Saldo: {credits.toLocaleString("pt-BR")} créditos</small>
					<SkewButton onClick={actions.exportPerformance}>Exportar desempenho</SkewButton>
					<Toggle
						label="Linhas de depuração"
						hint="Colisores e sombras"
						value={state.tests.debugLines}
						onChange={(debugLines) => settings.set("tests", { debugLines })}
					/>
				</aside>
			</div>
		</>
	);
}
