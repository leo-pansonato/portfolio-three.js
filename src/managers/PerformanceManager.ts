import * as THREE from "three";
import FrameProfiler, { summarize } from "../diagnostics/FrameProfiler";
import type SlownessProbe from "../diagnostics/SlownessProbe";
import GpuTimer from "../diagnostics/GpuTimer";
import type { PerformanceReading } from "../ui/telemetry/TelemetryFeed";

/** Etapas do quadro, na ordem em que o loop as percorre */
const SECTIONS = ["mundo", "física", "cena", "som", "painel", "desenho"] as const;
type Section = (typeof SECTIONS)[number];

/** Linhas do painel: o intervalo entre quadros, os totais de CPU e GPU e cada etapa da CPU */
const ROWS = [
	["frame", "Quadro"],
	["gpu", "Placa de vídeo"],
	["cpu", "Processador"],
	...SECTIONS.map((name) => [name, `· ${name}`] as const),
] as const;

/**
 * Quadros desenhados para medir uma imagem, e quantas vezes cada um: com pouco trabalho a placa reduz o ritmo, e uma imagem
 * leve pareceria mais cara que uma pesada. Só a segunda metade conta
 */
const IMAGE_FRAMES = 40;
const IMAGE_REPEATS = 3;

/** Custo da imagem parada */
export interface ImageCost {
	/** Tempo da placa de vídeo por quadro (ms); null se o navegador não o informa */
	readonly gpu: number | null;
	readonly resolution: readonly [width: number, height: number];
}

/** Quadros que o painel resume */
const PANEL_FRAMES = 300;

/**
 * Medidor de desempenho: tempo de CPU por etapa e de GPU por quadro, para a página da telemetria e em arquivo.
 * Com a página fechada, não mede nada.
 */
export default class PerformanceManager {
	private readonly profiler = new FrameProfiler<Section>(SECTIONS);
	private readonly gpuTimer: GpuTimer;
	private readonly addGpu = (time: number) => this.profiler.addGpu(time);
	private enabled = false;
	private measuring = false;
	private drawCalls = 0;
	private triangles = 0;

	/** @param describe contexto da medição que só o jogo conhece (carro, qualidade…) */
	constructor(
		private readonly renderer: THREE.WebGLRenderer,
		private readonly describe: () => Record<string, unknown>,
		private readonly soundDelay: () => number | null = () => null,
		private readonly probe: SlownessProbe | null = null,
	) {
		this.gpuTimer = new GpuTimer(renderer.getContext() as WebGL2RenderingContext);
		// um quadro tem vários passes; a contagem é a soma deles
		renderer.info.autoReset = false;
	}

	/** Ligar apaga a medição anterior; desligar a guarda, para exportar */
	setEnabled(enabled: boolean): void {
		if (enabled === this.enabled) return;
		this.enabled = enabled;
		// desligar vale já; ligar, só do próximo quadro em diante, para não medir um pela metade
		if (enabled) this.profiler.clear();
		else this.measuring = false;
	}

	/** Começo do quadro; `interval` é o tempo desde o anterior (s) */
	begin(interval: number): void {
		this.renderer.info.reset();
		this.measuring = this.enabled;
		if (this.measuring) this.profiler.begin(interval * 1000);
	}

	/** Fim de uma etapa */
	lap(section: Section): void {
		if (this.measuring) this.profiler.lap(section);
	}

	beginDraw(): void {
		if (this.measuring) this.gpuTimer.begin();
	}

	/** Fim do desenho, que é a última etapa */
	endDraw(): void {
		this.gpuTimer.end();
		if (!this.measuring) return;
		this.profiler.lap("desenho");
		this.profiler.end();
		this.gpuTimer.poll(this.addGpu);
		this.drawCalls = this.renderer.info.render.calls;
		this.triangles = this.renderer.info.render.triangles;
	}

	/** Desenha a mesma imagem por alguns quadros e mede a placa de vídeo */
	async measureImage(draw: () => void): Promise<ImageCost> {
		const times: number[] = [];
		const collect = (time: number) => times.push(time);
		const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
		if (this.gpuTimer.available) {
			for (let i = 0; i < IMAGE_FRAMES; i++) {
				await frame();
				this.gpuTimer.begin();
				draw();
				this.gpuTimer.end();
				for (let extra = 1; extra < IMAGE_REPEATS; extra++) draw();
				this.gpuTimer.poll(collect);
			}
			for (let i = 0; i < 4; i++) {
				await frame();
				this.gpuTimer.poll(collect);
			}
		}
		const settled = times.slice(times.length >> 1);
		const { width, height } = this.renderer.domElement;
		return {
			gpu: settled.length > 0 ? summarize(Float32Array.from(settled)).median : null,
			resolution: [width, height],
		};
	}

	/** Últimos segundos resumidos, para a página da telemetria */
	readonly read = (): PerformanceReading => ({
		rows: ROWS.map(([name, label]) => {
			const samples = this.profiler.samples(name, PANEL_FRAMES);
			return { label, summary: samples.length > 0 ? summarize(samples) : null };
		}),
		drawCalls: this.drawCalls,
		triangles: this.triangles,
		heapMB: readHeap(),
		soundDelayMs: this.soundDelay(),
		probing: this.probe?.progress ?? null,
		probe: this.probe?.results ?? [],
		resolution: [this.renderer.domElement.width, this.renderer.domElement.height],
	});

	/** Resumo e amostras dos últimos quadros (ms), com o que é preciso para comparar duas medições */
	report(): Record<string, unknown> {
		const { info, domElement } = this.renderer;
		const gl = this.renderer.getContext();
		const debugInfo = gl.getExtension("WEBGL_debug_renderer_info");
		const times = ROWS.map(([name]) => [name, this.profiler.samples(name)] as const);
		const round = (value: number) => Math.round(value * 100) / 100;
		return {
			date: new Date().toISOString(),
			userAgent: navigator.userAgent,
			gpu: gl.getParameter(debugInfo?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER) as string,
			gpuTimer: this.gpuTimer.available,
			resolution: [domElement.width, domElement.height],
			drawCalls: this.drawCalls,
			triangles: this.triangles,
			geometries: info.memory.geometries,
			textures: info.memory.textures,
			heapMB: readHeap(),
			...this.describe(),
			summary: Object.fromEntries(times.map(([name, samples]) => [name, summarize(samples)])),
			samples: Object.fromEntries(times.map(([name, samples]) => [name, Array.from(samples, round)])),
		};
	}

	/** Baixa o relatório como arquivo */
	download(): void {
		const link = document.createElement("a");
		link.href = URL.createObjectURL(new Blob([JSON.stringify(this.report())], { type: "application/json" }));
		link.download = `medicao-${new Date().toISOString().slice(0, 19).replaceAll(":", "-")}.json`;
		link.click();
		URL.revokeObjectURL(link.href);
	}
}

/** Memória JavaScript em uso (MB); só o Chrome e o Edge informam */
function readHeap(): number | null {
	const { memory } = performance as Performance & { memory?: { usedJSHeapSize: number } };
	return memory ? Math.round(memory.usedJSHeapSize / 1048576) : null;
}
