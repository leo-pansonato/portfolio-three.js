import { EngineEventName } from "./EngineEventDetector";
import EngineLayerMixer, { EngineBank, EngineEventClip } from "./EngineLayerMixer";

/**
 * Mixagem de cada evento: nível do motor contínuo durante o evento (0–1) e tempo final em que ele volta (s).
 * Partida, trocas e redução trazem o próprio motor e calam (ou quase) o contínuo: dois motores audíveis soam
 * dobrados; estalos somam por cima.
 */
const EVENT_MIX: Record<EngineEventName | "start", { duck: number; release: number }> = {
	start: { duck: 0, release: 0.7 },
	upshift: { duck: 0, release: 0.15 },
	downshift: { duck: 0.1, release: 0.35 },
	lift: { duck: 0.35, release: 0.35 },
	pops: { duck: 0.9, release: 0.2 },
};
/** Faixa de velocidade de leitura dos eventos: fora dela o timbre gravado se desfaz */
const MIN_EVENT_RATE = 0.8;
const MAX_EVENT_RATE = 1.25;
/** Entrada do evento, e saída do que for interrompido por outro (s) */
const EVENT_ATTACK = 0.02;
/** Variantes com rotação até 10% da mais próxima são sorteadas */
const VARIANT_SPREAD = 1.1;

/**
 * Constantes de tempo (s): o tom segue a rotação quase na hora; a carga (mistura das camadas) anda mais devagar,
 * para tirar o pé não ser degrau
 */
const RPM_TIME = 0.012;
const LOAD_TIME = 0.06;
/** Ciclos do motor entre saltos de leitura dentro da camada: sorteado na faixa, para a gravação curta não se repetir igual */
const JUMP_MIN_CYCLES = 3;
const JUMP_MAX_CYCLES = 9;
/** Pontos por ciclo na análise de fase das camadas */
const PHASE_POINTS = 256;
/** Amostras entre atualizações da mistura (o bloco do Web Audio) */
const BLOCK = 128;
/** Limites da correção de nível pela correlação entre camadas: quatro iguais em fase pedem 0,5; cancelamento, reforço */
const MIN_CORRECTION = 0.5;
const MAX_CORRECTION = 1.4;

interface Voice {
	/** Primeira amostra do laço, amostras por ciclo e ciclos no laço */
	start: number;
	cycle: number;
	cycles: number;
	/** Alinhamento com as outras camadas (ciclos) */
	phase: number;
	/** Fração da energia que se repete de um ciclo para o outro (0–1) */
	coherence: number;
	rms: number;
	/** Trecho em leitura e trecho anterior, que sai durante o salto (ciclos somados à fase do motor) */
	offset: number;
	previousOffset: number;
	/** Ciclo do motor em que a voz salta para outro trecho; o cruzamento dura o ciclo seguinte */
	jumpAt: number;
	gain: number;
	targetGain: number;
}

interface EventVoice {
	position: number;
	rate: number;
	end: number;
	/** Amostras de saída já tocadas e duração total */
	age: number;
	length: number;
	release: number;
	duck: number;
	/** Só sai pelo escapamento */
	exhaustOnly: boolean;
	/** Nível do motor contínuo quando o evento entrou */
	duckFrom: number;
	/** Amostras que faltam da saída rápida, ou −1 se não foi interrompido */
	cutting: number;
}

/** Variante do evento mais próxima da rotação (sorteada entre as próximas); null se o banco não tem o evento */
export function pickEventClip(
	events: readonly EngineEventClip[],
	name: string,
	rpm: number,
	random: () => number = Math.random,
): EngineEventClip | null {
	const distance = (event: EngineEventClip) => Math.abs(Math.log(rpm / event.rpm));
	const variants = events.filter((event) => event.name === name);
	const nearest = Math.min(...variants.map(distance));
	const near = variants.filter((event) => distance(event) <= nearest + Math.log(VARIANT_SPREAD));
	return near[Math.floor(random() * near.length)] ?? null;
}

/**
 * Motor por amostras síncrono ao virabrequim (ADR-0007), sem Web Audio: uma única fase do motor (ciclos de duas
 * voltas) comanda a leitura de todas as camadas, alinhadas entre si, então a mistura por rotação e carga não cancela
 * frequências. Dentro de cada camada a leitura salta para outro ciclo gravado a intervalos sorteados, sempre na mesma
 * fase, e a gravação curta não soa como laço. Eventos (partida, trocas, estalos) entram e saem com o motor contínuo em
 * cruzamento de potência constante. `process` não aloca.
 */
export default class EngineSynth {
	/** Rotação (rpm) e carga (0–1) pedidas; a síntese as suaviza por amostra e por bloco */
	rpm = 0;
	load = 0;

	private readonly voices: Voice[];
	/** Correlação entre cada par de camadas já alinhadas (−1 a 1) */
	private readonly correlation: Float64Array;
	private readonly mixer: EngineLayerMixer;
	private readonly lowestRpm: number;
	private readonly rpmStep: number;
	private readonly loadStep: number;
	/** Fase do motor (ciclos) */
	private phase = 0;
	/** Duas suavizações em série: a rotação chega por quadro, e uma só deixaria quinas no tom */
	private rpmStage = 0;
	private smoothRpm = 0;
	private smoothLoad = 0;
	/** Nível do motor contínuo sob os eventos (0–1) */
	private loops = 1;
	private event: EventVoice | null = null;
	private cutEvent: EventVoice | null = null;
	/** Amostra atual dos eventos, pelo motor inteiro e só pelo escapamento */
	private eventSample = 0;
	private exhaustSample = 0;

	constructor(
		private readonly samples: Float32Array,
		private readonly sampleRate: number,
		private readonly bank: EngineBank,
		private readonly random: () => number = Math.random,
	) {
		this.mixer = new EngineLayerMixer(bank.layers);
		this.lowestRpm = Math.min(...bank.layers.map((layer) => layer.rpm));
		this.rpmStep = 1 - Math.exp(-1 / (RPM_TIME * sampleRate));
		this.loadStep = 1 - Math.exp(-BLOCK / (LOAD_TIME * sampleRate));
		this.voices = bank.layers.map((layer) => {
			const length = (layer.loopEnd - layer.loopStart) * sampleRate;
			const cycles = Math.max(1, Math.round((length * layer.rpm) / 120 / sampleRate));
			return {
				start: layer.loopStart * sampleRate,
				cycle: length / cycles,
				cycles,
				phase: 0,
				coherence: 0,
				rms: 0,
				offset: 0,
				previousOffset: 0,
				jumpAt: this.nextJump(0),
				gain: 0,
				targetGain: 0,
			};
		});
		this.correlation = this.alignLayers();
	}

	/** Toca o evento na rotação dada (a partida, na rotação gravada); o que estiver tocando sai rápido */
	play(name: EngineEventName | "start", rpm: number): void {
		const clip = pickEventClip(this.bank.events, name, rpm || 1, this.random);
		if (!clip) return;
		const rate = name === "start" ? 1 : Math.min(MAX_EVENT_RATE, Math.max(MIN_EVENT_RATE, rpm / clip.rpm));
		const length = Math.floor(((clip.end - clip.start) * this.sampleRate) / rate);
		const { duck, release } = EVENT_MIX[name];
		if (this.event) {
			this.cutEvent = this.event;
			this.cutEvent.cutting = EVENT_ATTACK * this.sampleRate;
		}
		if (name === "start") this.loops = 0;
		this.event = {
			position: clip.start * this.sampleRate,
			rate,
			end: clip.end * this.sampleRate,
			age: 0,
			length,
			release: Math.min(release * this.sampleRate, length / 2),
			duck,
			exhaustOnly: name === "pops",
			duckFrom: this.loops,
			cutting: -1,
		};
	}

	/**
	 * Preenche as saídas com o próximo trecho
	 * @param out o motor inteiro, com partida e trocas
	 * @param exhaust o que só sai pelo escapamento: os estalos
	 */
	process(out: Float32Array, exhaust: Float32Array): void {
		for (let start = 0; start < out.length; start += BLOCK) {
			this.processBlock(out, exhaust, start, Math.min(BLOCK, out.length - start));
		}
	}

	private processBlock(out: Float32Array, exhaust: Float32Array, start: number, count: number): void {
		if (this.smoothRpm === 0) this.rpmStage = this.smoothRpm = this.rpm;
		this.smoothLoad += (this.load - this.smoothLoad) * this.loadStep;
		this.updateGains();

		const { voices } = this;
		const cyclesPerSample = 1 / (120 * this.sampleRate);
		for (let i = 0; i < count; i++) {
			this.rpmStage += (this.rpm - this.rpmStage) * this.rpmStep;
			this.smoothRpm += (this.rpmStage - this.smoothRpm) * this.rpmStep;
			this.phase += Math.max(this.smoothRpm, this.lowestRpm) * cyclesPerSample;

			this.stepEvent();
			let engine = 0;
			if (this.loops > 0) {
				const t = (i + 1) / count;
				for (let v = 0; v < voices.length; v++) {
					const voice = voices[v];
					if (voice.gain === 0 && voice.targetGain === 0) continue;
					engine += this.readVoice(voice) * (voice.gain + (voice.targetGain - voice.gain) * t);
				}
			}
			out[start + i] = engine * this.loops + this.eventSample;
			exhaust[start + i] = this.exhaustSample;
		}
		for (let v = 0; v < voices.length; v++) voices[v].gain = voices[v].targetGain;
	}

	/** Ganhos da mistura, corrigidos pela correlação: camadas em fase somam amplitude, não potência */
	private updateGains(): void {
		const { voices, mixer, correlation } = this;
		mixer.update(this.smoothRpm, this.smoothLoad);
		const { gains } = mixer;
		let wanted = 0;
		let expected = 0;
		for (let a = 0; a < voices.length; a++) {
			if (gains[a] < 1e-4) continue;
			const levelA = gains[a] * voices[a].rms;
			for (let b = 0; b < voices.length; b++) {
				if (gains[b] < 1e-4) continue;
				const product = levelA * gains[b] * voices[b].rms;
				expected += product * correlation[a * voices.length + b];
				if (a === b) wanted += product;
			}
		}
		const correction =
			expected > 0 ? Math.min(MAX_CORRECTION, Math.max(MIN_CORRECTION, Math.sqrt(wanted / expected))) : 1;
		for (let v = 0; v < voices.length; v++) {
			voices[v].targetGain = gains[v] < 1e-4 ? 0 : gains[v] * correction;
		}
	}

	private readVoice(voice: Voice): number {
		const progress = this.phase - voice.jumpAt;
		if (progress < 0) return this.readCycle(voice, voice.offset);
		if (voice.previousOffset === voice.offset) {
			// começa o salto: outro ciclo gravado, na mesma fase
			if (voice.cycles > 1) voice.offset += 1 + Math.floor(this.random() * (voice.cycles - 1));
		}
		if (progress >= 1 || voice.cycles === 1) {
			voice.offset %= voice.cycles;
			voice.previousOffset = voice.offset;
			voice.jumpAt = this.nextJump(this.phase);
			return this.readCycle(voice, voice.offset);
		}
		const fadeIn = Math.sin((progress * Math.PI) / 2);
		const fadeOut = Math.cos((progress * Math.PI) / 2);
		const level = 1 / Math.sqrt(1 + 2 * voice.coherence * fadeIn * fadeOut);
		return (
			(this.readCycle(voice, voice.offset) * fadeIn + this.readCycle(voice, voice.previousOffset) * fadeOut) *
			level
		);
	}

	private readCycle(voice: Voice, offset: number): number {
		return this.readSample(voice.start + ((this.phase + voice.phase + offset) % voice.cycles) * voice.cycle);
	}

	/** Interpolação cúbica (Hermite) da gravação */
	private readSample(position: number): number {
		const { samples } = this;
		const i = Math.floor(position);
		const t = position - i;
		const a = samples[i - 1] ?? 0;
		const b = samples[i] ?? 0;
		const c = samples[i + 1] ?? 0;
		const d = samples[i + 2] ?? 0;
		return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
	}

	private nextJump(phase: number): number {
		return phase + JUMP_MIN_CYCLES + this.random() * (JUMP_MAX_CYCLES - JUMP_MIN_CYCLES);
	}

	/** Avança os eventos uma amostra e ajusta o nível do motor contínuo */
	private stepEvent(): void {
		this.eventSample = this.exhaustSample = 0;
		if (this.cutEvent) {
			this.addEvent(this.cutEvent);
			if (this.cutEvent.cutting <= 0 || this.cutEvent.age >= this.cutEvent.length) this.cutEvent = null;
		}
		const event = this.event;
		if (!event) return;
		this.addEvent(event);
		const attack = Math.min(1, event.age / (EVENT_ATTACK * this.sampleRate));
		const left = event.length - event.age;
		if (left < event.release) {
			this.loops = event.duck + (1 - event.duck) * Math.cos(((left / event.release) * Math.PI) / 2);
		} else {
			this.loops = event.duck + (event.duckFrom - event.duck) * Math.cos((attack * Math.PI) / 2);
		}
		if (left <= 0) {
			this.event = null;
			this.loops = 1;
		}
	}

	private addEvent(event: EventVoice): void {
		const sample = this.readEvent(event);
		if (event.exhaustOnly) this.exhaustSample += sample;
		else this.eventSample += sample;
	}

	private readEvent(event: EventVoice): number {
		const attack = Math.min(1, event.age / (EVENT_ATTACK * this.sampleRate));
		const release = Math.max(0, Math.min(1, (event.length - event.age) / event.release));
		let level = Math.sin((attack * Math.PI) / 2) * Math.sin((release * Math.PI) / 2);
		if (event.cutting >= 0) {
			level *= Math.sin(((event.cutting / (EVENT_ATTACK * this.sampleRate)) * Math.PI) / 2);
			event.cutting--;
		}
		const sample = this.readSample(event.position) * level;
		event.position += event.rate;
		event.age++;
		return sample;
	}

	/**
	 * Gira a fase de cada camada para a posição de maior semelhança com a vizinha de rotação já alinhada (o ciclo médio
	 * de uma contra o da outra) e devolve a correlação entre todas
	 */
	private alignLayers(): Float64Array {
		const { voices } = this;
		const { layers } = this.bank;
		const means = voices.map((voice) => this.meanCycle(voice));
		const order = layers.map((_, index) => index);
		order.sort(
			(a, b) =>
				Number(layers[a].load === "off") - Number(layers[b].load === "off") || layers[a].rpm - layers[b].rpm,
		);
		for (let i = 1; i < order.length; i++) {
			const index = order[i];
			// primeira camada sem carga: compara com a de rotação mais próxima entre as com carga
			let reference = order[i - 1];
			if (layers[index].load === "off" && layers[reference].load !== "off") {
				for (const other of order.slice(0, i)) {
					const closer =
						Math.abs(layers[other].rpm - layers[index].rpm) <
						Math.abs(layers[reference].rpm - layers[index].rpm);
					if (closer) reference = other;
				}
			}
			let best = -Infinity;
			let shift = 0;
			for (let lag = 0; lag < PHASE_POINTS; lag++) {
				const value = circularProduct(means[reference], means[index], lag);
				if (value > best) {
					best = value;
					shift = lag;
				}
			}
			voices[index].phase = shift / PHASE_POINTS;
			const aligned = means[index].map((_, k) => means[index][(k + shift) % PHASE_POINTS]);
			means[index] = aligned;
		}

		const correlation = new Float64Array(voices.length ** 2);
		for (let a = 0; a < voices.length; a++) {
			for (let b = 0; b < voices.length; b++) {
				const level = voices[a].rms * voices[b].rms;
				correlation[a * voices.length + b] =
					a === b ? 1 : level > 0 ? circularProduct(means[a], means[b], 0) / level : 0;
			}
			const energy = voices[a].rms ** 2;
			voices[a].coherence = energy > 0 ? Math.min(1, circularProduct(means[a], means[a], 0) / energy) : 0;
		}
		return correlation;
	}

	/** Ciclo médio da camada em PHASE_POINTS pontos; mede também o nível eficaz do laço */
	private meanCycle(voice: Voice): Float64Array {
		const mean = new Float64Array(PHASE_POINTS);
		const counts = new Float64Array(PHASE_POINTS);
		const length = Math.floor(voice.cycle * voice.cycles);
		const first = Math.round(voice.start);
		let energy = 0;
		for (let i = 0; i < length; i++) {
			const sample = this.samples[first + i] ?? 0;
			energy += sample * sample;
			const point = Math.floor(((i / voice.cycle) % 1) * PHASE_POINTS);
			mean[point] += sample;
			counts[point]++;
		}
		voice.rms = Math.sqrt(energy / Math.max(1, length));
		for (let k = 0; k < PHASE_POINTS; k++) mean[k] /= Math.max(1, counts[k]);
		return mean;
	}
}

/** Média do produto de dois ciclos, o segundo adiantado de `lag` pontos */
function circularProduct(a: Float64Array, b: Float64Array, lag: number): number {
	let sum = 0;
	for (let k = 0; k < PHASE_POINTS; k++) sum += a[k] * b[(k + lag) % PHASE_POINTS];
	return sum / PHASE_POINTS;
}
