/** Inclinação que vira o volante até o fim, com sensibilidade 1 (rad) */
const FULL_TILT = 0.4;
/** Constante de tempo do filtro que tira o tremor da mão (s) */
const SMOOTH_TIME = 0.06;
/** Sem leitura depois disto, o aparelho não tem o sensor ou o navegador o bloqueou (ms) */
const WAIT = 1500;
/** Aparelho quase deitado: a gravidade diz pouco sobre o giro, e o ângulo é contido */
const MIN_UPRIGHT = 0.35;

const DEGREES = Math.PI / 180;

/** O Safari, e o Chrome aos poucos, só entregam o sensor depois de perguntar */
type AskingEvent = typeof DeviceOrientationEvent & { requestPermission?(): Promise<PermissionState> };

/**
 * Giro do aparelho como um volante, positivo para a direita (rad). Vale com ele em pé ou quase deitado e nos dois
 * sentidos da paisagem.
 * @param beta, gamma do `deviceorientation` (graus)
 * @param screenAngle `screen.orientation.angle` (graus)
 */
export function wheelAngle(beta: number, gamma: number, screenAngle: number): number {
	const [b, g, a] = [beta * DEGREES, gamma * DEGREES, screenAngle * DEGREES];
	// para onde fica o alto, nos eixos do aparelho, e daí nos da tela
	const upX = -Math.cos(b) * Math.sin(g);
	const upY = Math.sin(b);
	const right = upX * Math.cos(a) - upY * Math.sin(a);
	const top = upX * Math.sin(a) + upY * Math.cos(a);
	return Math.atan2(-right, Math.max(Math.abs(top), MIN_UPRIGHT));
}

/** Direção pela inclinação do celular */
export default class TiltSensor {
	sensitivity = 1;
	private angle = 0;
	private center = 0;
	/** Última leitura (ms); null = nenhuma ainda */
	private readAt: number | null = null;
	private timer = 0;
	private active = false;

	/**
	 * Liga o sensor. Chamar dentro de um toque do jogador: o navegador pode perguntar.
	 * @param onFail o sensor não existe ou foi negado
	 */
	async start(onFail: () => void): Promise<void> {
		if (this.active) return;
		this.active = true;
		const fail = () => {
			if (!this.active) return;
			this.stop();
			onFail();
		};
		try {
			const asking = globalThis.DeviceOrientationEvent as AskingEvent | undefined;
			if ((await asking?.requestPermission?.()) === "denied") return fail();
		} catch {
			return fail();
		}
		if (!this.active) return;
		window.addEventListener("deviceorientation", this.read);
		this.timer = window.setTimeout(() => this.readAt === null && fail(), WAIT);
	}

	stop(): void {
		this.active = false;
		this.readAt = null;
		window.clearTimeout(this.timer);
		window.removeEventListener("deviceorientation", this.read);
	}

	/** A posição de agora passa a ser o volante reto */
	recenter(): void {
		this.center = this.angle;
	}

	/** Curso do volante (−1 a 1), antes da curva de resposta */
	get travel(): number {
		if (this.readAt === null) return 0;
		return Math.min(1, Math.max(-1, ((this.angle - this.center) * this.sensitivity) / FULL_TILT));
	}

	private readonly read = ({ beta, gamma }: DeviceOrientationEvent): void => {
		if (beta === null || gamma === null) return;
		const now = performance.now();
		const angle = wheelAngle(beta, gamma, screen.orientation?.angle ?? 0);
		const keep = this.readAt === null ? 0 : Math.exp(-(now - this.readAt) / 1000 / SMOOTH_TIME);
		this.angle = angle + (this.angle - angle) * keep;
		this.readAt = now;
	};
}
