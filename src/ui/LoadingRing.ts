/** Duração do sumiço (ms); igual à transição de `#boot` em index.html */
const FADE_MS = 700;

/**
 * Anel de carregamento em volta do conta-giros. O HTML e o CSS dele estão em index.html, para aparecer antes do
 * JavaScript; aqui só entra o progresso real.
 */
export default class LoadingRing {
	private readonly root = document.getElementById("boot");
	private readonly arc = document.getElementById("boot-arc");
	private percent = -1;
	private finished = false;

	/** Progresso de 0 a 1; em 1 o anel some */
	update(progress: number): void {
		if (this.finished) return;
		if (this.arc) this.arc.style.strokeDashoffset = (1 - progress).toFixed(3);
		const percent = Math.round(progress * 100);
		if (percent !== this.percent) this.root?.setAttribute("aria-valuenow", String(percent));
		this.percent = percent;
		if (progress < 0.995) return;
		this.finished = true;
		this.root?.setAttribute("data-done", "");
		setTimeout(() => this.root?.remove(), FADE_MS);
	}
}
