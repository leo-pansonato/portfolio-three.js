/** Como pôr o jogo na tela inicial: `pronta` = o navegador instala; `compartilhar` = o jogador faz pelo menu do Safari */
export type Installation = "pronta" | "compartilhar" | null;

/** Evento do Chrome que o TypeScript ainda não descreve */
interface InstallPromptEvent extends Event {
	prompt(): Promise<unknown>;
}

const PHONE_UPRIGHT = "(pointer: coarse) and (orientation: portrait) and (max-width: 600px)";

/** Celular ou tablet: o dedo é o ponteiro principal */
export function isHandheld(): boolean {
	// nos testes não há janela
	return globalThis.matchMedia?.("(pointer: coarse)").matches ?? false;
}

/**
 * O que o navegador do celular oferece a um jogo: tela cheia, paisagem, tela acesa e instalação. Tudo é opcional: o
 * iPhone, por exemplo, não tem tela cheia, e o que falta é ignorado.
 */
export default class MobilePlatform {
	/** Escolha do jogador */
	fullscreen = true;
	/** O celular foi posto em pé, posição em que não dá para dirigir */
	onUpright: (() => void) | null = null;
	private installPrompt: InstallPromptEvent | null = null;
	private awake = false;
	private wakeLock: WakeLockSentinel | null = null;

	constructor() {
		window.addEventListener("beforeinstallprompt", (event) => {
			event.preventDefault();
			this.installPrompt = event as InstallPromptEvent;
		});
		window.addEventListener("appinstalled", () => (this.installPrompt = null));
		window.matchMedia(PHONE_UPRIGHT).addEventListener("change", ({ matches }) => matches && this.onUpright?.());
		// o navegador solta a trava quando a página some
		document.addEventListener("visibilitychange", () => {
			if (this.awake && !document.hidden) void this.holdScreen();
		});
		const notice = document.querySelector<HTMLElement>("#turn-phone")!;
		// com a rotação travada no aparelho, girar não basta: a tela cheia pode ser posta em paisagem
		notice.toggleAttribute("data-tap", document.fullscreenEnabled);
		notice.addEventListener("click", () => void this.goLandscape());
	}

	/** Chamar dentro de um toque em que o jogador vai dirigir: o navegador não aceita em outro momento */
	async enter(): Promise<void> {
		if (this.fullscreen && !isInstalled()) await this.goLandscape();
	}

	/** Tela acesa só enquanto se dirige: no menu, o aparelho pode dormir */
	stayAwake(awake: boolean): void {
		if (awake === this.awake) return;
		this.awake = awake;
		if (awake) void this.holdScreen();
		else void this.wakeLock?.release();
	}

	private async goLandscape(): Promise<void> {
		try {
			if (!document.fullscreenElement) {
				await document.documentElement.requestFullscreen({ navigationUI: "hide" });
			}
			// só em tela cheia
			await (screen.orientation as ScreenOrientation & { lock(to: string): Promise<void> }).lock("landscape");
		} catch {
			// sem suporte ou recusado: o aviso de girar o aparelho cobre o resto
		}
	}

	get installation(): Installation {
		if (this.installPrompt) return "pronta";
		return "standalone" in navigator && !isInstalled() ? "compartilhar" : null;
	}

	install(): void {
		void this.installPrompt?.prompt().catch(() => {});
		this.installPrompt = null; // cada pedido vale uma vez
	}

	private async holdScreen(): Promise<void> {
		try {
			this.wakeLock = await navigator.wakeLock.request("screen");
			// o jogador pausou enquanto o navegador respondia
			if (!this.awake) void this.wakeLock.release();
		} catch {
			// sem suporte ou pouca bateria
		}
	}
}

/** Aberto pela tela inicial, sem as barras do navegador */
function isInstalled(): boolean {
	return (
		window.matchMedia("(display-mode: fullscreen), (display-mode: standalone)").matches ||
		(navigator as { standalone?: boolean }).standalone === true
	);
}
