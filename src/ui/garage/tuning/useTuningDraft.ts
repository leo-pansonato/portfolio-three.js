import { useCallback, useEffect, useRef, useState } from "react";

import { sameTuning, Tuning } from "../../../data/vehicles/tuning";
import { buildCar } from "../../../game/economy/workshop";
import { carOf, Progress } from "../../../game/progress/progress";
import type { MenuActions } from "../../menu/mountMenu";

/** Espera o jogador soltar a barra antes de guardar e remontar o carro (ms) */
const SAVE_DELAY = 350;

/** Ajustes em edição: mudam na tela na hora e no carro logo depois, sem botão de salvar */
export function useTuningDraft(
	actions: MenuActions,
	vehicleId: string,
	saved: Tuning,
): { tuning: Tuning; change(tuning: Tuning): void } {
	const [draft, setDraft] = useState<Tuning | null>(null);
	const pending = useRef<{ tuning: Tuning; timer: ReturnType<typeof setTimeout> } | null>(null);

	const save = useCallback(() => {
		if (!pending.current) return;
		const { tuning, timer } = pending.current;
		clearTimeout(timer);
		pending.current = null;
		void actions
			.trade((progress) => saveTuning(progress, vehicleId, tuning))
			// o que mudou enquanto gravava continua em edição
			.then(() => setDraft((now) => (now === tuning ? null : now)));
	}, [actions, vehicleId]);

	const change = (tuning: Tuning) => {
		if (pending.current) clearTimeout(pending.current.timer);
		setDraft(tuning);
		pending.current = { tuning, timer: setTimeout(save, SAVE_DELAY) };
	};
	// sair da tela guarda na hora
	useEffect(() => save, [save]);

	return { tuning: draft && !sameTuning(draft, saved) ? draft : saved, change };
}

function saveTuning(progress: Progress, vehicleId: string, tuning: Tuning): Progress {
	return buildCar(progress, vehicleId, { parts: carOf(progress, vehicleId).installed, tuning });
}
