import { createVehicleSoundParams, VehicleSoundParams } from "./vehicleSound";

/** Amostras entre atualizações dos parâmetros (o bloco do Web Audio) */
const BLOCK = 128;
/** Constante de tempo dos parâmetros, que chegam por quadro (s) */
const PARAM_TIME = 0.03;

/** Nível de cada som na saída, no máximo do parâmetro */
const LEVEL = { squeal: 0.17, scrub: 0.75, wind: 0.8, road: 1.1, grit: 2.2 };

/** Frequência do canto de cada pneu com carga estática (Hz): próximas e diferentes, como um conjunto real */
const SQUEAL_HZ = [
	[735, 790],
	[640, 672],
];
/** Quanto o canto desce com o deslize (fração) e a velocidade em que isso acontece por inteiro (m/s) */
const SQUEAL_DROP = 0.25;
const SQUEAL_DROP_SPEED = 18;
/** Centro do raspar da borracha (Hz): sobe um pouco com o deslize (Hz por m/s) e para no teto, para não virar chiado */
const SCRUB_HZ = { base: 380, perSpeed: 14, max: 700 };
/** Em piso solto não há borracha raspando: o pneu empurra grãos, som mais grave e mais fraco */
const LOOSE_SCRUB = { pitch: 0.7, level: 0.7 };
/** Quanto o piso mais áspero aumenta o rolamento (fração) */
const ROUGH_ROAD = 1.4;
/** Grãos estalando sob as rodas: centro (Hz) e variação com a velocidade (Hz por m/s) */
const GRIT_HZ = { base: 700, perSpeed: 12 };

/** Onda de aderir devagar e soltar de repente: assimétrica, rica em harmônicos (fase 0–1) */
function stickSlipWave(phase: number): number {
	return Math.tanh(2.4 * Math.sin(2 * Math.PI * phase) + 0.7);
}
/** A onda em tabela, sem a média (corrente contínua): por amostra e por pneu, calculá-la pesa na thread de áudio */
const WAVE_SIZE = 2048;
const WAVE = Float32Array.from({ length: WAVE_SIZE }, (_, i) => stickSlipWave(i / WAVE_SIZE));
const WAVE_MEAN = WAVE.reduce((sum, x) => sum + x, 0) / WAVE_SIZE;
for (let i = 0; i < WAVE_SIZE; i++) WAVE[i] -= WAVE_MEAN;

const PARAMETERS = Object.keys(createVehicleSoundParams()) as (keyof VehicleSoundParams)[];

interface Squeal {
	phase: number;
	/** Variações lenta e rápida do tom e tremor do nível: ruído filtrado */
	drift: number;
	jitter: number;
	flutter: number;
}

/** Filtro de estado variável (Chamberlin): saídas passa-baixa e passa-faixa */
class StateFilter {
	low = 0;
	band = 0;
	private f = 0;

	constructor(private readonly damping: number) {}

	tune(frequency: number, sampleRate: number): void {
		this.f = 2 * Math.sin((Math.PI * Math.min(frequency, sampleRate / 8)) / sampleRate);
	}

	step(input: number): void {
		this.low += this.f * this.band;
		this.band += this.f * (input - this.low - this.damping * this.band);
	}
}

/** Um eixo: dois pneus que cantam (aderir e soltar) e o raspar da borracha */
class AxleVoice {
	readonly squeals: Squeal[] = [];
	readonly scrub = new StateFilter(1.1);
	/** Tira o resto de agudo que a passa-faixa deixa no raspar */
	readonly rubber = new StateFilter(1.2);
	squealGain = 0;
	scrubGain = 0;

	constructor() {
		for (let i = 0; i < 2; i++) this.squeals.push({ phase: i / 2, drift: 0, jitter: 0, flutter: 0 });
	}
}

/**
 * Pneus, rolamento e vento, sem Web Audio (testável em Node). Cada pneu que desliza canta por ciclos de aderir e
 * soltar: um tom saturado cuja altura oscila e desce com o deslize, somado ao raspar da borracha. Vento e rolamento são
 * ruído contínuo (não um laço) que clareia com a velocidade. `process` não aloca.
 */
export default class SurfaceSynth {
	/** Parâmetros pedidos; suavizados por bloco */
	readonly target: VehicleSoundParams;
	private readonly current: VehicleSoundParams;
	private readonly axles = [new AxleVoice(), new AxleVoice()];
	private readonly wind = new StateFilter(1.3);
	private readonly road = new StateFilter(0.9);
	private readonly grit = new StateFilter(1.2);
	private windGain = 0;
	private roadGain = 0;
	private gritGain = 0;
	private gust = 0;
	private seed: number;
	private readonly step: number;

	constructor(
		private readonly sampleRate: number,
		seed = 1,
	) {
		this.seed = seed;
		this.step = 1 - Math.exp(-BLOCK / (PARAM_TIME * sampleRate));
		this.target = createVehicleSoundParams();
		this.current = { ...this.target };
	}

	/**
	 * Preenche as saídas com o próximo trecho: pneus dianteiros, traseiros e o que cerca o carro (vento, rolamento e
	 * grãos)
	 */
	process(front: Float32Array, rear: Float32Array, air: Float32Array): void {
		for (let start = 0; start < air.length; start += BLOCK) {
			const count = Math.min(BLOCK, air.length - start);
			this.updateParams();
			const { current } = this;
			front.fill(0, start, start + count);
			rear.fill(0, start, start + count);
			this.addAxle(front, start, count, 0, current.frontSlide, current.frontLoad, current.frontLooseness);
			this.addAxle(rear, start, count, 1, current.rearSlide, current.rearLoad, current.rearLooseness);
			this.fillAir(air, start, count);
			for (let i = start; i < start + count; i++) {
				front[i] = Math.tanh(front[i]);
				rear[i] = Math.tanh(rear[i]);
				air[i] = Math.tanh(air[i]);
			}
		}
	}

	private updateParams(): void {
		const { current, target, step } = this;
		for (const name of PARAMETERS) current[name] += (target[name] - current[name]) * step;
	}

	private fillAir(out: Float32Array, start: number, count: number): void {
		const { sampleRate } = this;
		const { looseness, rolling, roughness, speed } = this.current;
		const windTo = LEVEL.wind * Math.min(1, speed / 75) ** 2;
		const roadTo = LEVEL.road * rolling * (1 + ROUGH_ROAD * roughness) * Math.min(1, speed / 60) ** 0.9;
		this.wind.tune(180 + 16 * speed, sampleRate);
		this.road.tune(130 + 4 * speed, sampleRate);
		// rajadas: variação lenta do nível do vento
		this.gust += (this.noise() - this.gust) * (1 - Math.exp((-2 * Math.PI * 0.8 * count) / sampleRate));
		const gust = Math.max(0.4, 1 + 5 * this.gust);
		for (let i = 0; i < count; i++) {
			const t = (i + 1) / count;
			this.wind.step(this.noise());
			this.road.step(this.noise());
			out[start + i] =
				this.wind.low * (this.windGain + (windTo * gust - this.windGain) * t) +
				this.road.low * (this.roadGain + (roadTo - this.roadGain) * t);
		}
		this.windGain = windTo * gust;
		this.roadGain = roadTo;
		this.addGrit(out, start, count, LEVEL.grit * rolling * looseness * Math.min(1, speed / 30));
	}

	/** Piso solto rolando: estalos esparsos, não um chiado contínuo */
	private addGrit(out: Float32Array, start: number, count: number, gainTo: number): void {
		if (gainTo + this.gritGain < 1e-5) {
			this.gritGain = 0;
			return;
		}
		this.grit.tune(GRIT_HZ.base + GRIT_HZ.perSpeed * this.current.speed, this.sampleRate);
		for (let i = 0; i < count; i++) {
			// a potência alta deixa só os picos do ruído: cada um é um grão
			const grain = this.noise() ** 9;
			this.grit.step(grain);
			out[start + i] += this.grit.low * (this.gritGain + ((gainTo - this.gritGain) * (i + 1)) / count);
		}
		this.gritGain = gainTo;
	}

	/**
	 * @param slide deslize da borracha (m/s)
	 * @param load carga do eixo sobre a estática
	 * @param looseness quanto o piso é solto (0–1): nele o pneu não canta
	 */
	private addAxle(
		out: Float32Array,
		start: number,
		count: number,
		index: number,
		slide: number,
		load: number,
		looseness: number,
	): void {
		const axle = this.axles[index];
		const { sampleRate } = this;
		const weight = Math.sqrt(Math.min(1.6, load));
		const bite = Math.min(1, slide / 5);
		const squealTo = LEVEL.squeal * (1 - looseness) * weight * bite * bite * (3 - 2 * bite);
		const scrubTo = LEVEL.scrub * (1 + (LOOSE_SCRUB.level - 1) * looseness) * weight * Math.min(1, slide / 14);
		if (squealTo + axle.squealGain + scrubTo + axle.scrubGain < 1e-5) {
			axle.squealGain = axle.scrubGain = 0;
			return;
		}
		const drop = 1 - SQUEAL_DROP * Math.min(1, slide / SQUEAL_DROP_SPEED);
		const pitch = drop * (1.08 - 0.08 * Math.min(2, load));
		const driftStep = 1 - Math.exp((-2 * Math.PI * 5) / sampleRate);
		const jitterStep = 1 - Math.exp((-2 * Math.PI * 70) / sampleRate);
		const flutterStep = 1 - Math.exp((-2 * Math.PI * 28) / sampleRate);
		const scrubHz =
			Math.min(SCRUB_HZ.max, SCRUB_HZ.base + SCRUB_HZ.perSpeed * slide) *
			(1 + (LOOSE_SCRUB.pitch - 1) * looseness);
		axle.scrub.tune(scrubHz, sampleRate);
		axle.rubber.tune(1.5 * scrubHz, sampleRate);
		for (let i = 0; i < count; i++) {
			const t = (i + 1) / count;
			let tone = 0;
			for (let s = 0; s < 2; s++) {
				const squeal = axle.squeals[s];
				squeal.drift += (this.noise() - squeal.drift) * driftStep;
				squeal.jitter += (this.noise() - squeal.jitter) * jitterStep;
				squeal.flutter += (this.noise() - squeal.flutter) * flutterStep;
				const frequency = SQUEAL_HZ[index][s] * pitch * (1 + 3 * squeal.drift + 0.35 * squeal.jitter);
				squeal.phase = (squeal.phase + frequency / sampleRate) % 1;
				tone += WAVE[(squeal.phase * WAVE_SIZE) & (WAVE_SIZE - 1)] * Math.max(0, 1 + 14 * squeal.flutter);
			}
			axle.scrub.step(this.noise());
			axle.rubber.step(axle.scrub.band);
			out[start + i] +=
				tone * (axle.squealGain + (squealTo - axle.squealGain) * t) +
				axle.rubber.low * (axle.scrubGain + (scrubTo - axle.scrubGain) * t);
		}
		axle.squealGain = squealTo;
		axle.scrubGain = scrubTo;
	}

	/** Ruído branco em [−1, 1) (xorshift) */
	private noise(): number {
		let x = this.seed;
		x ^= x << 13;
		x ^= x >>> 17;
		x ^= x << 5;
		this.seed = x;
		return x / 2147483648;
	}
}
