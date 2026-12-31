/** Quadros guardados: 60 s a 60 quadros por segundo */
const CAPACITY = 3600;

/** Distribuição de uma medida (ms) */
export interface TimeSummary {
	median: number;
	p95: number;
	p99: number;
	max: number;
}

/** Últimas `CAPACITY` amostras de uma medida */
class SampleRing {
	private readonly values = new Float32Array(CAPACITY);
	private count = 0;

	push(value: number): void {
		this.values[this.count++ % CAPACITY] = value;
	}

	clear(): void {
		this.count = 0;
	}

	/** Da mais antiga à mais nova; no máximo as `last` últimas */
	toArray(last = CAPACITY): Float32Array {
		const size = Math.min(this.count, last, CAPACITY);
		return Float32Array.from({ length: size }, (_, i) => this.values[(this.count - size + i) % CAPACITY]);
	}
}

export function summarize(samples: Float32Array): TimeSummary {
	const sorted = Float32Array.from(samples).sort();
	const at = (fraction: number) => sorted[Math.ceil(fraction * sorted.length) - 1] ?? 0;
	return { median: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1) };
}

/**
 * Tempo de cada etapa do quadro. O quadro é percorrido em ordem: `begin` abre e cada `lap` atribui a uma etapa o tempo
 * desde a marca anterior. Registrar não aloca; resumir aloca, e só acontece no painel e na exportação.
 */
export default class FrameProfiler<Section extends string> {
	private readonly rings: Record<string, SampleRing> = {};
	private lastLap = 0;
	private frameStart = 0;

	/** @param now relógio (ms) */
	constructor(
		readonly sections: readonly Section[],
		private readonly now: () => number = () => performance.now(),
	) {
		for (const name of ["frame", "cpu", "gpu", ...sections]) this.rings[name] = new SampleRing();
	}

	/** Começa um quadro; `interval` é o tempo desde o anterior (ms) */
	begin(interval: number): void {
		this.rings.frame.push(interval);
		this.frameStart = this.lastLap = this.now();
	}

	lap(section: Section): void {
		const now = this.now();
		this.rings[section].push(now - this.lastLap);
		this.lastLap = now;
	}

	end(): void {
		this.rings.cpu.push(this.now() - this.frameStart);
	}

	/** O resultado da placa de vídeo chega alguns quadros depois (ms) */
	addGpu(time: number): void {
		this.rings.gpu.push(time);
	}

	clear(): void {
		for (const ring of Object.values(this.rings)) ring.clear();
	}

	samples(name: Section | "frame" | "cpu" | "gpu", last?: number): Float32Array {
		return this.rings[name].toArray(last);
	}
}
