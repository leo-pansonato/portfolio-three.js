import type CameraController from "../components/CameraController";
import type Player from "../components/Player";
import type GarageTrack from "../components/tracks/GarageTrack";
import type { VehicleDefinition } from "../data/vehicles/types";
import garage from "../data/world/garage.json";
import type { GarageView } from "../camera/GarageCamera";
import type { MenuCommand } from "../input/GamepadMenuReader";
import type { InputFrame } from "../input/InputFrame";
import type GarageOpening from "../opening/GarageOpening";
import type { ShadowCaster } from "../render/garage/CarShadows";
import type ParkedCars from "../render/garage/ParkedCars";
import GarageStore, { GaragePhase } from "./GarageStore";

/** Comando a partir do qual o jogador quer dirigir ou trocar de vaga (0–1) */
const DRIVE_INPUT = 0.05;
/** O carro saiu quando o centro dele passa do portão por esta distância (m) */
const OUTSIDE = 3;

/** O que a garagem pede ao jogo */
export interface GarageEvents {
	/** Carros do jogador, na ordem das vagas */
	cars(): readonly string[];
	/** Carro montado como está guardado; o mesmo objeto enquanto nada muda */
	definition(vehicleId: string): VehicleDefinition;
	/** O carro é do jogador, e não um que ele só experimenta */
	owns(vehicleId: string): boolean;
	/** O cenário ainda está coberto pela madrugada */
	isNight(): boolean;
	/** Troca o carro em uso */
	takeCar(vehicleId: string): void;
	/** A tela e os comandos mudaram de dono */
	onPhaseChange(): void;
	/** O jogador confirmou: a partida */
	onStart(): void;
	/** O carro passou do portão */
	onLeave(): void;
	/** Escolhe o destino anterior (−1) ou o seguinte (+1) */
	turnDestination(step: number): void;
	/** Vaga livre confirmada: mostrar os carros à venda */
	openShop(vehicleId: string | null): void;
}

/**
 * Visita à garagem: a câmera anda entre as vagas, e confirmar liga o carro, abre o portão e entrega o volante. O carro
 * em uso só muda ao confirmar; até lá, os outros são só a aparência deles.
 */
export default class GarageVisit {
	readonly store = new GarageStore();
	/** Vaga do carro em uso */
	private playerBay = 0;
	/** O carro em uso acabou de mudar: o modelo parado fica na vaga até o novo aparecer */
	private swapping = false;
	/** Dirigir ou abrir a tunagem, pedido de madrugada: acontece assim que o cenário aparecer */
	private waiting: (() => void) | null = null;
	/** O acelerador já foi solto desde que a escolha começou */
	private armed = false;
	/** O carro já passou do portão */
	private left = false;
	private readonly casters: (ShadowCaster | null)[] = garage.bays.map(() => null);

	constructor(
		private readonly player: Player,
		private readonly camera: CameraController,
		private readonly opening: GarageOpening,
		private readonly parked: ParkedCars,
		private readonly track: () => GarageTrack | null,
		private readonly events: GarageEvents,
	) {}

	get active(): boolean {
		return this.store.getState().phase !== "away";
	}

	/** Os comandos do motorista ainda não chegam ao carro */
	get choosing(): boolean {
		const { phase } = this.store.getState();
		return phase !== "away" && phase !== "leaving";
	}

	/** O jogador chegou, ou voltou para escolher: o carro em uso vai para a vaga dele */
	enter(phase: "details" | "choosing" = "choosing"): void {
		this.left = false;
		this.waiting = null;
		this.updateBays();
		this.placePlayer();
		this.store.set({ focus: this.playerBay });
		this.camera.enterGarage(garage.bays[this.playerBay]);
		this.setPhase(phase);
	}

	/** A primeira imagem está na tela: o passeio pelos detalhes pode começar, se ninguém escolheu nada antes */
	startOpening(): void {
		if (this.store.getState().phase === "details") this.opening.start();
	}

	/** Os carros do jogador ou as peças deles mudaram */
	refresh(): void {
		const { vehicleId } = this.player;
		const { playerBay } = this;
		const { bays, focus } = this.store.getState();
		const seen = bays[focus];
		this.updateBays();
		if (!this.choosing) return;
		if (this.player.vehicleId !== vehicleId || this.playerBay !== playerBay) {
			this.choose();
			this.placePlayer();
		}
		if (this.store.getState().phase === "tuning") return;
		// a câmera segue o carro que mostrava
		const bay = this.store.getState().bays.indexOf(seen);
		if (seen) this.focusOn(bay < 0 ? this.playerBay : bay);
	}

	/** Abre a tunagem do carro da vaga em foco, que passa a ser o carro em uso */
	tune = (): void => {
		const { phase, bays, focus } = this.store.getState();
		const id = bays[focus];
		if (phase !== "choosing" || !id) return;
		if (!this.events.owns(id)) {
			this.events.openShop(id);
			return;
		}
		if (this.waitForDay(this.tune)) return;
		this.takeFocused();
		this.setPhase("tuning");
	};

	/** Mostra de perto uma parte do carro em uso */
	show = (view: GarageView): void => this.camera.garage?.show(view);

	/** Volta à câmera da vaga, do passeio ou da tunagem; responde false se já estava nela */
	choose = (): boolean => {
		const { phase } = this.store.getState();
		if (phase !== "details" && phase !== "tuning") return false;
		if (phase === "details") this.camera.stopInspection();
		else this.show("bay");
		this.setPhase("choosing");
		return true;
	};

	/** Sai de onde está para a tela anterior; responde false se não há uma */
	back(): boolean {
		const { onCommand } = this.store;
		if (this.store.getState().phase !== "tuning" || !onCommand) return this.choose();
		onCommand("back");
		return true;
	}

	/** Mostra a vaga deste carro; responde false se ele não tem uma */
	lookAtCar(vehicleId: string): boolean {
		const bay = this.store.getState().bays.indexOf(vehicleId);
		if (bay < 0) return false;
		if (!this.choosing) this.enter();
		this.look(bay);
		return true;
	}

	/** Mostra outra vaga */
	look = (bay: number): void => {
		if (!this.choosing) return;
		this.choose();
		this.focusOn(Math.min(garage.bays.length - 1, Math.max(0, bay)));
	};

	/** Liga o carro da vaga em foco, abre o portão e entrega o volante; na vaga livre, vai aos carros à venda */
	drive = (): void => {
		const { phase, bays, focus } = this.store.getState();
		if (phase !== "choosing") return;
		if (!bays[focus]) {
			this.events.openShop(null);
			return;
		}
		if (this.waitForDay(this.drive)) return;
		this.takeFocused();
		this.track()?.openGate(focus);
		this.events.onStart();
		this.camera.leaveGarage();
		this.setPhase("leaving");
	};

	readonly command = (command: MenuCommand): void => {
		const { phase, focus } = this.store.getState();
		if (phase === "tuning") this.store.onCommand?.(command);
		// no passeio, qualquer tecla só o encerra
		else if (this.choose()) return;
		else if (command === "left" || command === "previousTab") this.look(focus - 1);
		else if (command === "right" || command === "nextTab") this.look(focus + 1);
		else if (command === "confirm") this.drive();
		else if (command === "up" || command === "down") this.events.turnDestination(command === "up" ? -1 : 1);
		else if (command === "action") this.tune();
	};

	/** O jogador vai para outro lugar; chamar com a garagem ainda de pé */
	exit(): void {
		if (!this.active) return;
		this.camera.exitGarage();
		this.parked.dispose();
		this.swapping = this.player.standIn = false;
		this.setPhase("away");
	}

	/** Antes da física: o acelerador dirige, e o carro em uso fica parado até a partida */
	readControls(frame: InputFrame): void {
		if (this.choosing) {
			if (frame.throttle < DRIVE_INPUT) this.armed = true;
			else if (this.armed) {
				if (this.store.getState().phase === "details") this.choose();
				else this.drive();
			}
			if (!this.events.isNight()) this.waiting?.();
		}
		if (!this.choosing && !this.swapping) return;
		frame.throttle = frame.brake = frame.steer = 0;
		frame.boost = frame.steerDigital = false;
		frame.handbrake = true;
	}

	/** Depois de o carro em uso ter a pose do quadro */
	update(): void {
		if (!this.active) return;
		const { player, parked, playerBay } = this;
		// sem o modelo, o carro de luz assume e desliga `standIn`
		if (this.swapping && (player.isModelComplete || !player.standIn)) this.swapping = player.standIn = false;
		for (let bay = 0; bay < garage.bays.length; bay++) {
			const inUse = bay === playerBay;
			parked.show(bay, !inUse || this.swapping);
			parked.setSolid(bay, !inUse);
			// enquanto o modelo novo não aparece, a sombra é a do que está no lugar dele
			this.casters[bay] = (inUse && player.shadowCaster) || parked.at(bay);
		}
		this.track()?.castShadows(this.casters);
		if (this.choosing || this.left || player.chassisPose.position.x < garage.room.x[1] + OUTSIDE) return;
		this.left = true;
		this.events.onLeave();
	}

	/** De madrugada não há o que dirigir nem ver: guarda o pedido para quando o cenário aparecer */
	private waitForDay(action: () => void): boolean {
		this.waiting = this.events.isNight() ? action : null;
		return this.waiting !== null;
	}

	private setPhase(phase: GaragePhase): void {
		if (phase === this.store.getState().phase) return;
		this.armed = false;
		this.store.set({ phase });
		this.events.onPhaseChange();
	}

	private focusOn(bay: number): void {
		if (bay === this.store.getState().focus) return;
		this.waiting = null;
		this.camera.garage?.lookAt(garage.bays[bay]);
		this.store.set({ focus: bay });
	}

	/** Distribui os carros pelas vagas; um carro em uso que não é mais do jogador dá lugar ao primeiro dele */
	private updateBays(): void {
		const cars = this.events.cars();
		if (!cars.includes(this.player.vehicleId)) this.events.takeCar(cars[0]);
		const bays = garage.bays.map((_, bay) => cars[bay] ?? null);
		this.playerBay = Math.max(0, bays.indexOf(this.player.vehicleId));
		this.parked.set(
			bays.map((id) => id && { id, definition: this.events.definition(id) }).map((car) => car || null),
		);
		this.store.set({ bays });
	}

	/** Faz do carro em foco o carro em uso; false na vaga livre */
	private takeFocused(): boolean {
		const { bays, focus } = this.store.getState();
		const id = bays[focus];
		if (!id) return false;
		if (focus === this.playerBay) return true;
		this.playerBay = focus;
		this.swapping = this.player.standIn = this.parked.isLoaded(focus);
		this.events.takeCar(id);
		this.placePlayer();
		return true;
	}

	private placePlayer(): void {
		// o corpo do carro parado sai antes de o outro ocupar o lugar
		this.parked.setSolid(this.playerBay, false);
		this.player.arrive({ x: 0, y: 0, z: garage.bays[this.playerBay] }, { x: 1, z: 0 });
	}
}
