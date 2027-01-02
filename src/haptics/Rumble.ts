import type { Feel } from "./drivingFeel";

/** Cada efeito dura um pouco mais que o intervalo até o próximo, para não haver falhas (ms) */
const EFFECT_TIME = 130;
const INTERVAL = 80;
/** Abaixo disto o motor do controle nem gira */
const SILENCE = 0.03;
/** Sem motores nos gatilhos, parte do que eles diriam vai para o corpo do controle */
const TRIGGER_SHARE = { left: 0.5, right: 0.6 };

/** Pancada que o celular faz sentir: ele só tem um motor, sem força */
const KNOCK = { level: 0.45, time: 60, rest: 250 };

/** Parte da API que o TypeScript ainda não descreve */
type Actuator = GamepadHapticActuator & { readonly effects?: readonly string[] };

/** Faz o controle vibrar, em efeitos curtos renovados; não faz nada onde o navegador não oferece */
export default class Rumble {
	/** Força escolhida pelo jogador (0–1) */
	strength = 1;
	private nextAt = 0;
	private active: Actuator | null = null;

	/** @param now relógio do quadro (ms) */
	update(pad: Gamepad | null, feel: Readonly<Feel>, now: number): void {
		const actuator = (pad?.vibrationActuator as Actuator | null | undefined) ?? null;
		if (!actuator || this.strength === 0) {
			this.stop();
			return;
		}
		if (now < this.nextAt) return;
		const triggers = actuator.effects?.includes("trigger-rumble") ?? false;
		const share = triggers ? 0 : 1;
		const level = (value: number) => Math.min(1, value) * this.strength;
		const strong = level(Math.max(feel.strong, share * TRIGGER_SHARE.left * feel.left));
		const weak = level(Math.max(feel.weak, share * TRIGGER_SHARE.right * Math.max(feel.left, feel.right)));
		const [left, right] = [level(feel.left), level(feel.right)];
		if (Math.max(strong, weak, left * (1 - share), right * (1 - share)) < SILENCE) {
			this.stop();
			return;
		}
		this.nextAt = now + INTERVAL;
		this.active = actuator;
		const effect = { duration: EFFECT_TIME, strongMagnitude: strong, weakMagnitude: weak };
		const playing = triggers
			? actuator.playEffect("trigger-rumble", { ...effect, leftTrigger: left, rightTrigger: right })
			: actuator.playEffect("dual-rumble", effect);
		// com a página escondida o navegador recusa
		playing?.catch(() => {});
	}

	/** Batidas no celular; o iPhone não deixa a página vibrar */
	knock(feel: Readonly<Feel>, now: number): void {
		if (feel.strong < KNOCK.level || now < this.nextAt) return;
		this.nextAt = now + KNOCK.rest;
		navigator.vibrate?.(Math.round(KNOCK.time * Math.min(1, feel.strong)));
	}

	stop(): void {
		const { active } = this;
		this.active = null;
		this.nextAt = 0;
		active?.reset?.()?.catch(() => {});
	}
}
