import { Quaternion, Vector3 } from "three";
import { Viewpoint } from "../camera/viewpoint";

/** Posição e orientação no mundo; a da câmera olha para −Z */
export interface SoundPose {
	readonly position: Readonly<Vector3>;
	readonly quaternion: Readonly<Quaternion>;
}

/** Como um som chega ao ouvinte */
export interface Hearing {
	gain: number;
	/** Corte dos agudos (Hz) */
	cutoff: number;
	/** −1 (esquerda) a 1 (direita) */
	pan: number;
}

type Filter = Omit<Hearing, "pan">;

interface Source {
	/** Lugar no carro: fração da metade do comprimento à frente do centro, e altura (m) */
	readonly along: number;
	readonly height: number;
	/** Sentido para onde o som sai: 1 = frente, −1 = traseira; `behind` é o que sobra do outro lado da carroceria */
	readonly faces?: 1 | -1;
	readonly behind?: Filter;
}

const SOURCES = {
	engine: { along: 0.6, height: 0, faces: 1, behind: { gain: 0.7, cutoff: 6000 } },
	exhaust: { along: -1, height: -0.4, faces: -1, behind: { gain: 0.5, cutoff: 1800 } },
	frontTires: { along: 0.6, height: -0.6 },
	rearTires: { along: -0.6, height: -0.6 },
} satisfies Record<string, Source>;
export type SourceName = keyof typeof SOURCES;

/** Som aberto: nada abafa */
export const OPEN = 20000;
/**
 * Câmeras presas ao carro: nível e corte de cada som, sem depender da distância. No capô, o motor está logo abaixo e o
 * vento bate no ouvinte; na cabine, a parede corta-fogo abafa o motor, e a carroceria inteira, o escapamento.
 */
const ATTACHED: Record<Exclude<Viewpoint, "outside">, Record<SourceName | "air", Filter>> = {
	hood: {
		engine: { gain: 1.7, cutoff: 9000 },
		exhaust: { gain: 0.45, cutoff: 1600 },
		frontTires: { gain: 0.9, cutoff: OPEN },
		rearTires: { gain: 0.55, cutoff: 6000 },
		air: { gain: 1.25, cutoff: OPEN },
	},
	cabin: {
		engine: { gain: 1.2, cutoff: 1700 },
		exhaust: { gain: 0.8, cutoff: 750 },
		frontTires: { gain: 0.6, cutoff: 1500 },
		rearTires: { gain: 0.6, cutoff: 1500 },
		air: { gain: 0.6, cutoff: 1500 },
	},
};

/** Distância em que o som tem nível 1 (m), quanto ele cai além dela e os limites */
const REFERENCE_DISTANCE = 5;
const ROLLOFF = 0.7;
const DISTANCE_GAIN = { min: 0.25, max: 1.3 };
/** Cosseno do ângulo entre a saída do som e o ouvinte em que a carroceria começa a abafar e em que abafa tudo */
const SHADE = { from: 0.2, to: -0.8 };
/**
 * Abertura do estéreo: de fora, maior que a real, para o lado ser percebido; preso ao carro, menor, porque um motor
 * sempre de um lado cansa. Nada soa só num ouvido.
 */
const WIDTH = { outside: 1.4, attached: 0.7 };
const MAX_PAN = 0.85;
/** Mais perto que isto, a direção perde o sentido (m) */
const NEAR = 1;

/**
 * Onde está cada som do carro em relação a quem ouve (ADR-0007, item 4): lado, distância e quanto a carroceria abafa.
 * Sem Web Audio, testável em Node. Não aloca por quadro.
 */
export default class SoundStage {
	private listener!: SoundPose;
	private car!: SoundPose;
	private halfLength = 0;
	private viewpoint: Viewpoint = "outside";
	private readonly right = new Vector3();
	private readonly forward = new Vector3();
	private readonly point = new Vector3();
	private readonly offset = new Vector3();

	/** @param carLength comprimento do carro (m) */
	update(listener: SoundPose, car: SoundPose, carLength: number, viewpoint: Viewpoint): void {
		this.listener = listener;
		this.car = car;
		this.halfLength = carLength / 2;
		this.viewpoint = viewpoint;
		this.right.set(1, 0, 0).applyQuaternion(listener.quaternion);
		this.forward.set(1, 0, 0).applyQuaternion(car.quaternion);
	}

	hear(name: SourceName, out: Hearing): Hearing {
		const { along, height, faces, behind }: Source = SOURCES[name];
		this.point
			.set(along * this.halfLength, height, 0)
			.applyQuaternion(this.car.quaternion)
			.add(this.car.position);
		out.pan = this.panTo(this.point);
		if (this.viewpoint !== "outside") {
			const { gain, cutoff } = ATTACHED[this.viewpoint][name];
			out.gain = gain;
			out.cutoff = cutoff;
			return out;
		}
		const distance = Math.max(NEAR, this.offset.length());
		const near = (REFERENCE_DISTANCE / distance) ** ROLLOFF;
		out.gain = Math.min(DISTANCE_GAIN.max, Math.max(DISTANCE_GAIN.min, near));
		out.cutoff = OPEN;
		if (faces && behind) {
			// `offset` vai do ouvinte ao som
			const facing = (-faces * this.offset.dot(this.forward)) / distance;
			const shade = Math.min(1, Math.max(0, (SHADE.from - facing) / (SHADE.from - SHADE.to)));
			out.gain *= 1 + (behind.gain - 1) * shade;
			out.cutoff *= (behind.cutoff / OPEN) ** shade;
		}
		return out;
	}

	/** Vento e piso, que cercam o ouvinte */
	hearAir(out: Hearing): Hearing {
		const { gain, cutoff } =
			this.viewpoint === "outside" ? { gain: 1, cutoff: OPEN } : ATTACHED[this.viewpoint].air;
		out.gain = gain;
		out.cutoff = cutoff;
		out.pan = 0;
		return out;
	}

	/** Lado em que um ponto do mundo (m) soa */
	panTo(point: Readonly<{ x: number; y: number; z: number }>): number {
		const { x, y, z } = this.listener.position;
		this.offset.set(point.x - x, point.y - y, point.z - z);
		const width = this.viewpoint === "outside" ? WIDTH.outside : WIDTH.attached;
		const side = (width * this.offset.dot(this.right)) / Math.max(NEAR, this.offset.length());
		return Math.min(MAX_PAN, Math.max(-MAX_PAN, side));
	}
}
