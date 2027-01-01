/** Conta em segundo plano antes de devolver a vez à tela (ms): dirigindo, sobra pouco do quadro */
const BUDGET = { driving: 3, paused: 10 };

/**
 * Pausa para contas longas divididas em fatias curtas: só espera de verdade quando o tempo da vez acabou, e dirigindo
 * usa no máximo uma vez por quadro.
 */
export function createRest(isPaused: () => boolean): () => Promise<void> {
	let turnStart = 0;
	return async () => {
		const paused = isPaused();
		if (performance.now() - turnStart < (paused ? BUDGET.paused : BUDGET.driving)) return;
		await new Promise<unknown>((resolve) => (paused ? setTimeout(resolve) : requestAnimationFrame(resolve)));
		turnStart = performance.now();
	};
}
