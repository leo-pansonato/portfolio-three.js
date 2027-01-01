import { DEFAULT_INPUT_BINDINGS, DrivingControl, INPUT_ACTIONS, InputAction, InputBindings } from "./InputBindings";
import GamepadMenuReader, { MenuCommand } from "./GamepadMenuReader";
import { DEFAULT_STEERING } from "./steering";
import { createInputFrame, createLookInput, InputFrame, LookInput } from "./InputFrame";

type ActionHandler = () => void;

/** Janela em que o Esc que soltou o ponteiro ainda pode chegar como tecla (ms) */
const POINTER_ESCAPE_TIME = 200;

/** Navegação do menu pelo teclado */
const MENU_KEYS: Readonly<Record<string, MenuCommand>> = {
	arrowup: "up",
	arrowdown: "down",
	arrowleft: "left",
	arrowright: "right",
	q: "previousTab",
	e: "nextTab",
	enter: "confirm",
	" ": "confirm",
};

/**
 * Lê teclado, mouse e gamepad. Produz um InputFrame e um LookInput por quadro (update)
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
	private readonly gamepadActions: ReadonlyArray<readonly [InputAction, number]>;
	private readonly heldKeys = new Set<string>();

	private mouseDeltaX = 0; // px acumulados desde o último update
	private mouseDeltaY = 0;
	private zoomSteps = 0; // entalhes da roda acumulados desde o último update
	private pointerLocked = false;
	private lastMoveTime = Date.now(); // ms

	private gamepadIndex = -1;
	private gamepadPrevButtons: boolean[] = [];

	// valores analógicos 0–1 do quadro
	private throttle = 0;
	private brake = 0;
	private left = 0;
	private right = 0;
	private lookYawRate = 0; // rad/s
	private lookPitchRate = 0;

	constructor(bindings: InputBindings = DEFAULT_INPUT_BINDINGS) {
		this.bindings = bindings;

		for (const action of INPUT_ACTIONS) this.handlers.set(action, []);
		this.mapKeys();

		const gamepadActions: [InputAction, number][] = [];
		for (const [name, button] of Object.entries(bindings.gamepadButtons)) {
			if (button !== undefined && this.handlers.has(name as InputAction)) {
				gamepadActions.push([name as InputAction, button]);
			}
		}
		this.gamepadActions = gamepadActions;

		this.setupEventListeners();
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

	private emit(action: InputAction): void {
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

		document.addEventListener("click", () => {
			if (this.menu) return;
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
		window.addEventListener("blur", () => this.heldKeys.clear());

		window.addEventListener("gamepadconnected", (e: GamepadEvent) => {
			console.log(`[Gamepad] Conectado: ${e.gamepad.id}`);
			this.gamepadIndex = e.gamepad.index;
			this.gamepadPrevButtons = new Array(e.gamepad.buttons.length).fill(false);
		});

		window.addEventListener("gamepaddisconnected", (e: GamepadEvent) => {
			console.log(`[Gamepad] Desconectado: ${e.gamepad.id}`);
			if (e.gamepad.index === this.gamepadIndex) {
				this.gamepadIndex = -1;
				this.gamepadPrevButtons = [];
			}
		});
	}

	/**
	 * Gamepad atual; o polling acha controles já conectados antes do carregamento da página
	 */
	private getGamepad(gamepads: readonly (Gamepad | null)[]): Gamepad | null {
		if (this.gamepadIndex >= 0 && gamepads[this.gamepadIndex]) {
			return gamepads[this.gamepadIndex];
		}

		for (let i = 0; i < gamepads.length; i++) {
			const gamepad = gamepads[i];
			if (gamepad) {
				if (this.gamepadIndex !== i) {
					console.log(`[Gamepad] Detectado via polling: ${gamepad.id}`);
					this.gamepadIndex = i;
					this.gamepadPrevButtons = new Array(gamepad.buttons.length).fill(false);
				}
				return gamepad;
			}
		}

		return null;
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

		const gamepads = navigator.getGamepads();
		const gamepad = this.getGamepad(gamepads);
		if (gamepad) {
			this.processGamepad(gamepad);
			if (this.menu) this.menuReader.update(gamepad, performance.now(), this.emitMenuCommand);
		}
		const lookGamepad = this.getLookGamepad(gamepads, gamepad);
		if (lookGamepad) {
			this.processLookStick(lookGamepad, lookGamepad === gamepad);
		}

		// teclado sobrescreve o gamepad
		this.processKeyboard();

		const frame = this.frame;
		frame.throttle = this.throttle;
		frame.brake = this.brake;
		frame.steer = this.right - this.left;
		frame.steerDigital = this.isKeyHeld("left") || this.isKeyHeld("right");
		frame.handbrake = this.isControlHeld("handbrake");
		frame.boost = this.isControlHeld("boost");

		const look = this.look;
		look.deltaX = this.mouseDeltaX;
		look.deltaY = this.mouseDeltaY;
		look.pointerLocked = this.pointerLocked;
		look.yawRate = this.lookYawRate;
		look.pitchRate = this.lookPitchRate;
		look.zoomSteps = this.zoomSteps;
		look.secondsSinceMove = (Date.now() - this.lastMoveTime) / 1000;
		this.mouseDeltaX = 0;
		this.mouseDeltaY = 0;
		this.zoomSteps = 0;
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

	private processGamepad(gamepad: Gamepad): void {
		const buttons = gamepad.buttons;
		const axes = gamepad.axes;
		const config = this.bindings.gamepad;

		// ações discretas na borda de subida
		for (const [action, button] of this.gamepadActions) {
			if (button >= buttons.length) continue;
			if (buttons[button].pressed && !this.gamepadPrevButtons[button]) {
				this.emit(action);
			}
		}

		for (let i = 0; i < buttons.length; i++) {
			this.gamepadPrevButtons[i] = buttons[i].pressed;
		}

		if (axes.length > config.steerAxis) {
			const steer = this.shapeSteering(axes[config.steerAxis]);
			if (steer < 0) {
				this.left = -steer;
			} else if (steer > 0) {
				this.right = steer;
			}
		}

		if (buttons.length > Math.max(config.throttleButton, config.brakeButton)) {
			const throttle = buttons[config.throttleButton].value;
			const brake = buttons[config.brakeButton].value;
			if (throttle > config.deadzone) this.throttle = throttle;
			if (brake > config.deadzone) this.brake = brake;
		}
	}

	/** Controle da câmera: o da direção se servir; senão o primeiro com mapeamento padrão */
	private getLookGamepad(gamepads: readonly (Gamepad | null)[], driving: Gamepad | null): Gamepad | null {
		if (!this.bindings.gamepad.lookStandardMappingOnly) return driving;
		if (driving?.mapping === "standard") return driving;
		for (let i = 0; i < gamepads.length; i++) {
			const gamepad = gamepads[i];
			if (gamepad?.mapping === "standard") return gamepad;
		}
		return null;
	}

	/** Analógico da câmera: zona morta radial, curva de resposta e taxa em rad/s */
	private processLookStick(gamepad: Gamepad, isDrivingGamepad: boolean): void {
		const config = this.bindings.gamepad;
		const axes = gamepad.axes;
		const steerAxis = isDrivingGamepad ? config.steerAxis : -1;
		const x = config.lookAxisX < axes.length && config.lookAxisX !== steerAxis ? axes[config.lookAxisX] : 0;
		const y = config.lookAxisY < axes.length && config.lookAxisY !== steerAxis ? axes[config.lookAxisY] : 0;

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
		const button = this.bindings.gamepadButtons[control];
		return button !== undefined && this.gamepadPrevButtons[button] === true;
	}

	private shapeSteering(value: number): number {
		const travel = (Math.abs(value) - this.steerDeadzone) / (1 - this.steerDeadzone);
		return travel > 0 ? Math.sign(value) * Math.pow(Math.min(1, travel), this.steerCurve) : 0;
	}

	private handleKeyDown(e: KeyboardEvent): void {
		const key = e.key.toLowerCase();
		const command = MENU_KEYS[key];
		if (this.menu && command && !e.ctrlKey && !e.altKey && !e.metaKey) {
			// num botão com o foco, Enter e espaço são do navegador
			if (command === "confirm" && (e.repeat || document.activeElement !== document.body)) return;
			e.preventDefault();
			if (!e.repeat) this.staleKey = false;
			// só as setas repetem
			if (e.repeat && (this.staleKey || command === "previousTab" || command === "nextTab")) return;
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
		if (this.pointerLocked) {
			this.lastMoveTime = Date.now();
		}
	}
}
