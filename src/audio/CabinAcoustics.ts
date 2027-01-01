import { random } from "../core/random";

/** Primeira ressonância do ar da cabine: meia onda em cerca de 2 m, do painel ao encosto de trás */
const BOOM = { frequency: 85, q: 1.1, gain: 4 };
/** Cabine forrada: o som some (−60 dB) neste tempo (s) */
const DECAY = 0.08;
/** Caminhos das primeiras reflexões a mais que o som direto (m): vidro lateral, teto, para-brisa e vidro traseiro */
const REFLECTIONS = [0.5, 0.8, 1.3, 2.6];
const SPEED_OF_SOUND = 343;
/** Nível do som refletido */
const WET = 0.35;
const SWITCH_TIME = 0.05;

/** Resposta de uma cabine de carro: poucas reflexões próximas e uma cauda curta, diferente em cada ouvido */
export function cabinImpulse(sampleRate: number, ear: number): Float32Array<ArrayBuffer> {
	const impulse = new Float32Array(Math.ceil(DECAY * sampleRate));
	const first = Math.floor((REFLECTIONS[0] / SPEED_OF_SOUND) * sampleRate);
	for (let i = first; i < impulse.length; i++) {
		impulse[i] = 0.25 * (2 * random(1, ear, i, 0, 0) - 1) * 10 ** ((-3 * i) / impulse.length);
	}
	REFLECTIONS.forEach((path, i) => {
		// cada ouvido fica uns centímetros mais perto de um lado
		const delay = (path + 0.06 * (ear === i % 2 ? 1 : -1)) / SPEED_OF_SOUND;
		impulse[Math.round(delay * sampleRate)] += (i % 2 ? -1 : 1) / (1 + path);
	});
	return impulse;
}

/** O ar em volta do ouvinte: ao ar livre não muda nada; na cabine, soma a ressonância e as reflexões de um espaço pequeno */
export default class CabinAcoustics {
	readonly input: BiquadFilterNode;
	private readonly reflections: GainNode;
	private inside = false;

	constructor(
		private readonly context: AudioContext,
		destination: AudioNode,
	) {
		this.input = context.createBiquadFilter();
		this.input.type = "peaking";
		this.input.frequency.value = BOOM.frequency;
		this.input.Q.value = BOOM.q;
		this.input.gain.value = 0;
		this.input.gain.automationRate = "k-rate";
		this.input.connect(destination);

		const impulse = context.createBuffer(2, Math.ceil(DECAY * context.sampleRate), context.sampleRate);
		for (const ear of [0, 1]) impulse.copyToChannel(cabinImpulse(context.sampleRate, ear), ear);
		const convolver = context.createConvolver();
		convolver.buffer = impulse;
		this.reflections = context.createGain();
		this.reflections.gain.value = 0;
		this.input.connect(this.reflections).connect(convolver).connect(destination);
	}

	set enclosed(inside: boolean) {
		if (inside === this.inside) return;
		this.inside = inside;
		const now = this.context.currentTime;
		this.input.gain.setTargetAtTime(inside ? BOOM.gain : 0, now, SWITCH_TIME);
		this.reflections.gain.setTargetAtTime(inside ? WET : 0, now, SWITCH_TIME);
	}
}
