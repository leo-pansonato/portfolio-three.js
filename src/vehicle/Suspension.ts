import { VehicleSuspensionConfig } from "../data/vehicles/types";

/** Resultado de uma roda no último `computeForces`; forças ao longo da normal de contato (N) */
export interface SuspensionWheel {
	inContact: boolean;
	/** Comprimento livre, também a extensão máxima (m) */
	readonly restLength: number;
	/** Comprimento da suspensão, da fixação ao centro da roda (m) */
	length: number;
	/** Compressão a partir do comprimento livre (m; positiva comprimida) */
	compression: number;
	/** Velocidade de compressão (m/s; positiva comprimindo) */
	compressionRate: number;
	springForce: number;
	damperForce: number;
	bumpStopForce: number;
	antiRollForce: number;
	/** Força total sobre o chassi (N, ≥ 0: o pneu só empurra) */
	force: number;
}

/** Velocidade (m/s) em que as válvulas do amortecedor abrem: dali em diante ele segura metade por m/s a mais */
const DAMPER_KNEE = 0.3;
const OPEN_VALVE_DAMPING = 0.5;

/**
 * Parte da força que o batente devolve ao descomprimir a partir desta velocidade (m/s): a espuma dele gasta o resto em
 * calor. Até lá a perda cresce aos poucos; de uma vez, o carro que repousa no batente ficaria vibrando.
 */
const BUMP_STOP_RETURN = 0.3;
const BUMP_STOP_RETURN_SPEED = 0.3;

/** Quanto o pneu amassa além do fim de curso (m); mais que isso, quem apoia o carro é a carroceria */
const MAX_TIRE_CRUSH = 0.06;

/** Amortecedor assimétrico, mais macio em movimento rápido (N; positivo empurra o chassi para longe do chão) */
export function damperForce(config: Readonly<VehicleSuspensionConfig>, compressionRate: number): number {
	const damping = compressionRate > 0 ? config.compressionDamping : config.reboundDamping;
	const speed = Math.abs(compressionRate);
	const effective = speed > DAMPER_KNEE ? DAMPER_KNEE + OPEN_VALVE_DAMPING * (speed - DAMPER_KNEE) : speed;
	return compressionRate > 0 ? damping * effective : -damping * effective;
}

/**
 * Batente progressivo (rigidez × penetração²) em série com o pneu, que também cede: numa quina ou queda, a roda não
 * empurra mais do que o pneu aguenta. Zero até `maxCompression − bumpStopLength` (N).
 */
export function bumpStopForce(config: Readonly<VehicleSuspensionConfig>, compression: number): number {
	const { maxCompression, bumpStopLength, bumpStopStiffness, tireStiffness } = config;
	const travel = Math.min(compression, maxCompression + MAX_TIRE_CRUSH) - (maxCompression - bumpStopLength);
	if (travel <= 0 || bumpStopStiffness <= 0) return 0;
	// rigidez · x² = pneu · (travel − x)
	const ratio = tireStiffness / bumpStopStiffness;
	const penetration = (Math.sqrt(ratio * ratio + 4 * ratio * travel) - ratio) / 2;
	return bumpStopStiffness * penetration * penetration;
}

/**
 * Suspensão própria por roda (ADR-0003, etapa 2): mola, amortecedor, batente e barra estabilizadora por eixo
 * (rodas 0/1 dianteiras, 2/3 traseiras).
 * Só calcula forças a partir da medição de cada roda; quem mede (raio) e aplica é o VehiclePhysics.
 * Sem alocação por passo.
 */
export default class Suspension {
	readonly wheels: SuspensionWheel[] = [];
	/** Valores já com as diferenças de cada eixo: [dianteiro, traseiro] */
	private readonly axles: readonly Readonly<VehicleSuspensionConfig>[];

	/**
	 * @param carRestLength comprimento livre (m), antes da diferença de cada eixo
	 */
	constructor(
		private readonly config: Readonly<VehicleSuspensionConfig>,
		carRestLength: number,
		wheelCount = 4,
	) {
		const { front, rear } = config.axles;
		this.axles = [front, rear].map(({ spring, compression, rebound, drop }) => ({
			...config,
			springRate: config.springRate * spring,
			compressionDamping: config.compressionDamping * compression,
			reboundDamping: config.reboundDamping * rebound,
			maxCompression: config.maxCompression - drop,
		}));
		for (let i = 0; i < wheelCount; i++) {
			const restLength = carRestLength - (i < 2 ? front : rear).drop;
			this.wheels.push({
				inContact: false,
				restLength,
				length: restLength,
				compression: 0,
				compressionRate: 0,
				springForce: 0,
				damperForce: 0,
				bumpStopForce: 0,
				antiRollForce: 0,
				force: 0,
			});
		}
	}

	/**
	 * Medição de uma roda no estado atual; sem contato a roda fica estendida
	 * @param length comprimento (m), limitado ao comprimento livre
	 * @param compressionRate velocidade de compressão (m/s; positiva comprimindo)
	 */
	setContact(index: number, inContact: boolean, length: number, compressionRate: number): void {
		const wheel = this.wheels[index];
		wheel.inContact = inContact;
		wheel.length = inContact ? Math.min(wheel.restLength, Math.max(0, length)) : wheel.restLength;
		wheel.compression = wheel.restLength - wheel.length;
		wheel.compressionRate = inContact ? compressionRate : 0;
	}

	/** Forças de todas as rodas a partir das medições atuais */
	computeForces(): void {
		const { wheels, axles } = this;
		const { antiRollStiffness } = this.config;
		for (let i = 0; i < wheels.length; i++) {
			const wheel = wheels[i];
			const config = axles[i < 2 ? 0 : 1];
			wheel.springForce = config.springRate * wheel.compression;
			wheel.damperForce = damperForce(config, wheel.compressionRate);
			const returning = Math.min(1, Math.max(0, -wheel.compressionRate / BUMP_STOP_RETURN_SPEED));
			wheel.bumpStopForce = bumpStopForce(config, wheel.compression) * (1 - (1 - BUMP_STOP_RETURN) * returning);
			wheel.antiRollForce = 0;
		}

		if (wheels.length >= 2) this.applyAntiRoll(0, 1, antiRollStiffness.front);
		if (wheels.length >= 4) this.applyAntiRoll(2, 3, antiRollStiffness.rear);

		for (let i = 0; i < wheels.length; i++) {
			const wheel = wheels[i];
			wheel.force = wheel.inContact
				? Math.max(0, wheel.springForce + wheel.damperForce + wheel.bumpStopForce + wheel.antiRollForce)
				: 0;
		}
	}

	/** Barra estabilizadora entre as rodas esquerda e direita de um eixo (rigidez em N/m) */
	private applyAntiRoll(left: number, right: number, stiffness: number): void {
		const force = stiffness * (this.wheels[left].compression - this.wheels[right].compression);
		this.wheels[left].antiRollForce = force;
		this.wheels[right].antiRollForce = -force;
	}
}
