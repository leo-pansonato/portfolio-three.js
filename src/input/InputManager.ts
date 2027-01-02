import DeviceStore, { InputDevice } from "./DeviceStore";
import {
	DEFAULT_INPUT_BINDINGS,
	DrivingControl,
	INPUT_ACTIONS,
	InputAction,
	InputBindings,
	PadControl,
} from "./InputBindings";
import GamepadMenuReader, { MenuCommand } from "./GamepadMenuReader";
import { DEFAULT_STEERING } from "./steering";
import { PAD, PadLayout } from "./padLayout";
import PadReader, { PadState } from "./PadReader";
import TiltSensor from "./TiltSensor";
import TouchDriving from "./TouchDriving";
import { createInputFrame, createLookInput, InputFrame, LookInput } from "./InputFrame";

type ActionHandler = () => void;

/** O que as telas de controle usam da entrada */
export type PadInput = Pick<InputManager, "device" | "pad" | "capturePadButton" | "emit">;
/** O que os controles de toque usam dela */
export type TouchInput = Pick<InputManager, "touch" | "tilt" | "emit">;

/** Janela em que o Esc que soltou o ponteiro ainda pode chegar como tecla (ms) */
const POINTER_ESCAPE_TIME = 200;

/** O dedo percorre menos tela que o mouse para o mesmo giro da câmera */
const TOUCH_LOOK = 2.2;

/** Movimento que conta como passar a usar o mouse (px) */
const MOUSE_TRAVEL = 40;

/** Comandos que valem de novo com a tecla segurada */
const REPEATING: ReadonlySet<MenuCommand> = new Set(["up", "down", "left", "right"]);

/** Navegação do menu pelo teclado */
const MENU_KEYS: Readonly<Record<string, MenuCommand>> = {
	arrowup: "up",
	arrowdown: "down",
	arrowleft: "left",
	arrowright: "right",
	q: "previousTab",
	e: "nextTab",
	t: "action",
	z: "extra",
	enter: "confirm",
	" ": "confirm",
};

/**
 * Lê teclado, mouse, gamepad e toque. Produz um InputFrame e um LookInput por quadro (update)
 * e emite ações discretas para quem as assinou com on(); não conhece quem as trata.
 */
export default class InputManager {
	/** Comandos do motorista deste quadro (reescritos em update) */
	readonly frame: InputFrame = createInputFrame();
	/** Olhar livre (mouse e analógico) deste quadro (reescrito em update) */
	readonly look: LookInput = createLookInput();

	/** Zona morta do analógico da direção (0–1, reescalada) */
	steerDeadzone = DEFAULT_STEERING.deadzone;
	/** Expoente da curva dele: 1 = linear; acima disso, mais precisão perto do centro */
	steerCurve = DEFAULT_STEERING.stickCurve;

	/** O jogador soltou o ponteiro (Esc do navegador), sem ter pedido isso ao jogo */
	onPointerLost: (() => void) | null = null;

	/** Navegação do menu, por teclado ou controle, enquanto `menuOpen` */
	onMenuCommand: ((command: MenuCommand) => void) | null = null;

	/** Botão do controle apertado, antes de qualquer efeito dele */
	onPadPress: (() => void) | null = null;

	/** O que o jogador está usando, para a tela mostrar teclas ou botões */
	readonly device: DeviceStore;

	/** Dedos nos controles da tela, que os informa */
	readonly touch = new TouchDriving();
	readonly tilt = new TiltSensor();

	/** Recebe o próximo botão do controle no lugar do jogo; null devolve os botões a ele */
	private onPadButton: ((button: number) => void) | null = null;
	private readonly pads = new PadReader();
	private readonly menuReader = new GamepadMenuReader();
	private readonly emitMenuCommand = (command: MenuCommand) => this.onMenuCommand?.(command);
	private bindings: InputBindings;
	private menu = false;
	/** A tecla segurada é de uma tela que já saiu: a repetição dela não vale na nova */
	private staleKey = false;
	/** O próprio jogo soltou o ponteiro */
	private releasing = false;
	private pointerLostAt = -Infinity; // ms
	private readonly handlers = new Map<InputAction, ActionHandler[]>();
	private readonly actionByKey = new Map<string, InputAction>();
	private gamepadActions: readonly (readonly [InputAction, number])[] = [];
	private readonly heldKeys = new Set<string>();

	private mouseDeltaX = 0; // px acumulados desde o último update
	private mouseDeltaY = 0;
	private zoomSteps = 0; // entalhes da roda acumulados desde o último update
	private pointerLocked = false;
	private lastMoveTime = Date.now(); // ms

	private mouseTravel = 0; // px desde o último uso de outro dispositivo

	// valores analógicos 0–1 do quadro
	private throttle = 0;
	private brake = 0;
	private left = 0;
	private right = 0;
	private lookYawRate = 0; // rad/s
	private lookPitchRate = 0;

	/** @param device o que se espera que o jogador use, até ele usar outro */
	constructor(bindings: InputBindings = DEFAULT_INPUT_BINDINGS, device: InputDevice = "keys") {
		this.bindings = bindings;
		this.device = new DeviceStore(device);

		for (const action of INPUT_ACTIONS) this.handlers.set(action, []);
		this.mapKeys();
		this.setPadButtons(bindings.gamepadButtons);
		this.setupEventListeners();
	}

	/** Troca os botões do controle; os do menu são fixos */
	setPadButtons(gamepadButtons: InputBindings["gamepadButtons"]): void {
		this.bindings = { ...this.bindings, gamepadButtons };
		this.gamepadActions = Object.entries(gamepadButtons).filter((entry): entry is [InputAction, number] =>
			this.handlers.has(entry[0] as InputAction),
		);
	}

	/** Mapeamentos que o jogador fez para controles que o navegador não traduz */
	setPadLayouts(layouts: Readonly<Record<string, PadLayout>>): void {
		this.pads.setLayouts(layouts);
	}

	/** Controle em uso, como está neste quadro */
	get pad(): PadState | null {
		return this.pads.active;
	}

	/** Entrega os próximos botões do controle a quem está escolhendo um; null = de volta ao jogo */
	capturePadButton(handler: ((button: number) => void) | null): void {
		this.onPadButton = handler;
		this.menuReader.reset();
	}

	/** Troca as teclas; as demais ligações continuam */
	setKeys(keys: InputBindings["keys"]): void {
		this.bindings = { ...this.bindings, keys };
		this.heldKeys.clear();
		this.mapKeys();
	}

	private mapKeys(): void {
		this.actionByKey.clear();
		for (const action of INPUT_ACTIONS) {
			for (const key of this.bindings.keys[action]) this.actionByKey.set(key.toLowerCase(), action);
		}
	}

	get isPointerLocked(): boolean {
		return this.pointerLocked;
	}

	/** Menu na frente do jogo: só a tecla e o botão de pausa agem, e o mouse volta a ser do navegador */
	get menuOpen(): boolean {
		return this.menu;
	}

	set menuOpen(open: boolean) {
		// quem chega dirigindo não perde o acelerador
		if (open === this.menu) return;
		this.menu = open;
		this.menuReader.reset();
		if (!open) return;
		this.touch.reset();
		this.heldKeys.clear();
		this.releasePointer();
	}

	/** A tela mudou: o que estiver apertado precisa ser solto antes de valer nela */
	awaitRelease(): void {
		this.menuReader.reset();
		this.staleKey = true;
	}

	lockPointer(): void {
		// o navegador recusa logo depois de um Esc; o próximo clique resolve
		(document.body.requestPointerLock() as Promise<void> | undefined)?.catch(() => {});
	}

	private releasePointer(): void {
		if (document.pointerLockElement !== document.body) return;
		this.releasing = true;
		document.exitPointerLock();
	}

	/** Assina uma ação discreta; o handler roda uma vez por pressionamento */
	on(action: InputAction, handler: ActionHandler): void {
		this.handlers.get(action)!.push(handler);
	}

	/** Chamado também pelos botões da tela */
	emit(action: InputAction): void {
		if (this.menu && action !== "togglePause") return;
		for (const handler of this.handlers.get(action)!) {
			handler();
		}
	}

	private setupEventListeners(): void {
		document.addEventListener("keydown", (e) => this.handleKeyDown(e));
		document.addEventListener("keyup", (e) => this.heldKeys.delete(e.key.toLowerCase()));
		document.addEventListener("mousemove", (e) => this.handleMouseMove(e));
		document.addEventListener("contextmenu", (e) => e.preventDefault());
		document.addEventListener("wheel", (e) => this.handleWheel(e), { passive: false });
		document.addEventListener("mousedown", (e) => this.handleMouseDown(e));
		// na captura: a tela em uso pode ficar com o evento
		document.addEventListener(
			"pointerdown",
			(e) => this.device.use((e as PointerEvent).pointerType === "touch" ? "touch" : "keys"),
			true,
		);

		document.addEventListener("click", () => {
			if (this.menu || this.device.getState().device === "touch") return;
			if (document.pointerLockElement !== document.body) this.lockPointer();
			else this.releasePointer();
		});

		document.addEventListener("pointerlockchange", () => {
			const wasLocked = this.pointerLocked;
			this.pointerLocked = document.pointerLockElement === document.body;
			if (wasLocked && !this.pointerLocked && !this.releasing) {
				this.pointerLostAt = performance.now();
				this.onPointerLost?.();
			}
			this.releasing = false;
			// a trava pedida antes de o menu abrir chega depois dele
			if (this.pointerLocked && this.menu) this.releasePointer();
		});
		// as teclas soltas fora da janela não chegam aqui
		window.addEventListener("blur", () => {
			this.heldKeys.clear();
			this.touch.reset();
		});
	}

	/**
	 * Lê os dispositivos e reescreve frame e look; chamar uma vez por quadro, antes da física
	 */
	update(): void {
		this.throttle = 0;
		this.brake = 0;
		this.left = 0;
		this.right = 0;

		this.lookYawRate = 0;
		this.lookPitchRate = 0;

		this.pads.update();
		const pad = this.pads.active;
		// se outro assumiu no lugar do que sumiu, quem ouve sabe das duas coisas
		if (this.pads.lost) this.device.setPad(null);
		this.device.setPad(pad);
		if (pad) this.processPad(pad);
		// um volante sem mapeamento conhecido dirige, e a câmera fica com outro controle
		const lookPad = pad?.mapped ? pad : this.pads.otherMapped();
		if (lookPad) this.processLookStick(lookPad);
		const touching = this.device.getState().device === "touch";
		if (touching) this.processTouch();

		// teclado sobrescreve o gamepad
		this.processKeyboard();

		const frame = this.frame;
		frame.throttle = this.throttle;
		frame.brake = this.brake;
		frame.steer = this.right - this.left;
		if (this.isKeyHeld("left") || this.isKeyHeld("right")) frame.steerBy = "keys";
		frame.handbrake = this.isControlHeld("handbrake") || (touching && this.touch.isHeld("handbrake"));
		frame.boost = this.isControlHeld("boost") || (touching && this.touch.isHeld("boost"));

		const look = this.look;
		look.deltaX = this.mouseDeltaX;
		look.deltaY = this.mouseDeltaY;
		look.dragging = this.pointerLocked || touching;
		look.returning = touching;
		look.yawRate = this.lookYawRate;
		look.pitchRate = this.lookPitchRate;
		look.zoomSteps = this.zoomSteps;
		look.secondsSinceMove = (Date.now() - this.lastMoveTime) / 1000;
		this.mouseDeltaX = 0;
		this.mouseDeltaY = 0;
		this.zoomSteps = 0;
	}

	private processTouch(): void {
		const { touch, tilt } = this;
		if (touch.scheme === "inclinar") touch.travel = tilt.travel;
		const { steer, throttle, brake } = touch;
		this.frame.steerBy = touch.scheme === "setas" ? "keys" : "touch";
		if (steer !== 0) {
			this.left = Math.max(0, -steer);
			this.right = Math.max(0, steer);
		}
		this.throttle = Math.max(this.throttle, throttle);
		this.brake = Math.max(this.brake, brake);
		// o navegador ainda imita o mouse em alguns toques
		this.mouseDeltaX = touch.lookX * TOUCH_LOOK;
		this.mouseDeltaY = touch.lookY * TOUCH_LOOK;
		if (touch.isHeld("look")) this.lastMoveTime = Date.now();
		touch.lookX = touch.lookY = 0;
	}

	/** Roda: entalhe de mouse ≈ 1 passo; trackpad soma frações. Limitado a ±1 por evento. */
	private handleWheel(e: WheelEvent): void {
		if (this.menu) return;
		e.preventDefault();
		const pixels = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 800 : e.deltaY;
		this.zoomSteps += Math.max(-1, Math.min(1, pixels / 100));
	}

	private handleMouseDown(e: MouseEvent): void {
		if (this.menu) return;
		for (const [action, button] of Object.entries(this.bindings.mouseButtons)) {
			if (button !== e.button) continue;
			e.preventDefault(); // sem rolagem automática do clique da roda
			this.emit(action as InputAction);
		}
	}

	private processPad(pad: PadState): void {
		const { pressed, held, axes } = pad;
		const { steerAxis, deadzone } = this.bindings.gamepad;

		for (let i = 0; i < pressed.length; i++) {
			if (!pressed[i] || held[i]) continue;
			this.onPadPress?.();
			this.onPadButton?.(i);
		}
		if (pad.used) {
			this.mouseTravel = 0;
			this.device.use("pad");
		}
		if (this.onPadButton) return;

		// ações discretas na borda de subida
		for (const [action, button] of this.gamepadActions) if (pressed[button] && !held[button]) this.emit(action);
		if (this.menu) this.menuReader.update(pad, performance.now(), this.emitMenuCommand);

		const steer = this.shapeSteering(axes[steerAxis]);
		if (steer !== 0) this.frame.steerBy = "stick";
		if (steer < 0) this.left = -steer;
		else if (steer > 0) this.right = steer;

		const throttle = this.padValue(pad, "throttle");
		const brake = this.padValue(pad, "brake");
		if (throttle > deadzone) this.throttle = throttle;
		if (brake > deadzone) this.brake = brake;
	}

	/** Quanto o botão de um comando está apertado (0–1); nos botões simples, tudo ou nada */
	private padValue(pad: PadState, control: PadControl): number {
		const button = this.bindings.gamepadButtons[control];
		if (button === undefined) return 0;
		const analog = button === PAD.l2 || button === PAD.r2;
		return analog ? pad.values[button] : pad.pressed[button] ? 1 : 0;
	}

	/** Analógico da câmera: zona morta radial, curva de resposta e taxa em rad/s */
	private processLookStick({ axes }: PadState): void {
		const config = this.bindings.gamepad;
		const x = axes[config.lookAxisX];
		const y = axes[config.lookAxisY];

		const magnitude = Math.hypot(x, y);
		if (magnitude <= config.lookDeadzone) return;

		const scaled = Math.min(1, (magnitude - config.lookDeadzone) / (1 - config.lookDeadzone));
		const rate = (Math.pow(scaled, config.lookExponent) * config.lookMaxRate) / magnitude;
		this.lookYawRate = x * rate;
		this.lookPitchRate = -y * rate;
		this.lastMoveTime = Date.now();
	}

	private processKeyboard(): void {
		if (this.isKeyHeld("throttle")) this.throttle = 1;
		if (this.isKeyHeld("brake")) this.brake = 1;
		if (this.isKeyHeld("left")) {
			this.left = 1;
			this.right = 0;
		}
		if (this.isKeyHeld("right")) {
			this.right = 1;
			this.left = 0;
		}
	}

	private isKeyHeld(control: DrivingControl): boolean {
		const keys = this.bindings.keys[control];
		for (let i = 0; i < keys.length; i++) {
			if (this.heldKeys.has(keys[i])) return true;
		}
		return false;
	}

	/** Tecla segurada ou botão do gamepad pressionado no último update */
	private isControlHeld(control: "handbrake" | "boost"): boolean {
		if (this.isKeyHeld(control)) return true;
		return this.pads.active !== null && !this.onPadButton && this.padValue(this.pads.active, control) >= 0.5;
	}

	private shapeSteering(value: number): number {
		const travel = (Math.abs(value) - this.steerDeadzone) / (1 - this.steerDeadzone);
		return travel > 0 ? Math.sign(value) * Math.pow(Math.min(1, travel), this.steerCurve) : 0;
	}

	private handleKeyDown(e: KeyboardEvent): void {
		const key = e.key.toLowerCase();
		this.mouseTravel = 0;
		this.device.use("keys");
		const command = MENU_KEYS[key];
		if (this.menu && command && !e.ctrlKey && !e.altKey && !e.metaKey) {
			// num botão com o foco, Enter e espaço são do navegador
			if (command === "confirm" && document.activeElement !== document.body) {
				// segurado, ele apertaria também o botão que recebe o foco depois: uma compra sem querer
				if (e.repeat) e.preventDefault();
				return;
			}
			e.preventDefault();
			if (!e.repeat) this.staleKey = false;
			if (e.repeat && (this.staleKey || !REPEATING.has(command))) return;
			this.onMenuCommand?.(command);
			return;
		}
		if (this.heldKeys.has(key)) return;
		this.heldKeys.add(key);

		const action = this.actionByKey.get(key);
		// alguns navegadores entregam também a tecla que soltou o ponteiro: não pode desfazer a pausa
		if (action === "togglePause" && performance.now() - this.pointerLostAt < POINTER_ESCAPE_TIME) return;
		if (action) this.emit(action);
	}

	private handleMouseMove(e: MouseEvent): void {
		this.mouseDeltaX += e.movementX;
		this.mouseDeltaY += e.movementY;
		// um esbarrão no mouse não tira os botões do controle da tela
		this.mouseTravel += Math.abs(e.movementX) + Math.abs(e.movementY);
		if (this.mouseTravel > MOUSE_TRAVEL && this.device.getState().device === "pad") this.device.use("keys");
		if (this.pointerLocked) {
			this.lastMoveTime = Date.now();
		}
	}
}
