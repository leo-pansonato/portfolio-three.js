import * as THREE from "three";
import FrameProfiler, { summarize, TimeSummary } from "../diagnostics/FrameProfiler";
import GpuTimer from "../diagnostics/GpuTimer";
import { devMode } from "./DevModeManager";

/** Etapas do quadro, na ordem em que o loop as percorre */
const SECTIONS = ["física", "cena", "som", "painel", "desenho"] as const;
type Section = (typeof SECTIONS)[number];

/** Linhas do painel: o intervalo entre quadros, os totais de CPU e GPU e cada etapa da CPU */
const ROWS = [
	["frame", "quadro"],
	["gpu", "GPU"],
	["cpu", "CPU"],
	...SECTIONS.map((name) => [name, `· ${name}`] as const),
] as const;
const COLUMNS = ["median", "p95", "p99", "max"] as const satisfies readonly (keyof TimeSummary)[];

/** Intervalo entre atualizações do painel (s) e quadros que ele resume */
const PANEL_INTERVAL = 0.5;
const PANEL_FRAMES = 300;

/**
 * Medidor de desempenho do modo de desenvolvimento: tempo de CPU por etapa e de GPU por quadro, no painel e em arquivo.
 * Com o modo desligado, não mede nada.
 */
export default class PerformanceManager {
	private readonly profiler = new FrameProfiler<Section>(SECTIONS);
	private readonly gpuTimer: GpuTimer;
	private readonly addGpu = (time: number) => this.profiler.addGpu(time);
	private readonly cells: HTMLElement[][] = [];
	private readonly drawInfo = document.createElement("span");
	private measuring = false;
	private panelTime = 0;

	/** @param describe contexto da medição que só o jogo conhece (carro, qualidade…) */
	constructor(
		private readonly renderer: THREE.WebGLRenderer,
		private readonly describe: () => Record<string, unknown>,
	) {
		this.gpuTimer = new GpuTimer(renderer.getContext() as WebGL2RenderingContext);
		// um quadro tem vários passes; a contagem é a soma deles
		renderer.info.autoReset = false;
		this.mountPanel(document.getElementById("performance-panel"));
		devMode.subscribe("performance", (enabled) => {
			// desligar vale já; ligar, só do próximo quadro em diante, para não medir um pela metade
			if (!enabled) this.measuring = false;
			this.profiler.clear();
		});
	}

	/** Começo do quadro; `interval` é o tempo desde o anterior (s) */
	begin(interval: number): void {
		this.renderer.info.reset();
		this.measuring = devMode.isEnabled();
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
	endDraw(interval: number): void {
		this.gpuTimer.end();
		if (!this.measuring) return;
		this.profiler.lap("desenho");
		this.profiler.end();
		this.gpuTimer.poll(this.addGpu);
		this.panelTime += interval;
		if (this.panelTime < PANEL_INTERVAL) return;
		this.panelTime = 0;
		this.updatePanel();
	}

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
			drawCalls: info.render.calls,
			triangles: info.render.triangles,
			geometries: info.memory.geometries,
			textures: info.memory.textures,
			heapMB: readHeap(),
			...this.describe(),
			summary: Object.fromEntries(times.map(([name, samples]) => [name, summarize(samples)])),
			samples: Object.fromEntries(times.map(([name, samples]) => [name, Array.from(samples, round)])),
		};
	}

	private download(): void {
		const link = document.createElement("a");
		link.href = URL.createObjectURL(new Blob([JSON.stringify(this.report())], { type: "application/json" }));
		link.download = `medicao-${new Date().toISOString().slice(0, 19).replaceAll(":", "-")}.json`;
		link.click();
		URL.revokeObjectURL(link.href);
	}

	private mountPanel(container: HTMLElement | null): void {
		if (!container) return;
		const table = document.createElement("table");
		table.className = "telemetry";
		const head = table.createTHead().insertRow();
		for (const title of ["ms", "mediana", "p95", "p99", "máx."]) {
			const cell = document.createElement("th");
			cell.textContent = title;
			head.appendChild(cell);
		}
		const body = table.createTBody();
		for (const [, label] of ROWS) {
			const row = body.insertRow();
			const name = document.createElement("th");
			name.textContent = label;
			row.appendChild(name);
			this.cells.push(COLUMNS.map(() => row.insertCell()));
		}
		const button = document.createElement("button");
		button.textContent = "Exportar medição";
		button.addEventListener("click", () => this.download());
		container.append(table, this.drawInfo, button);
	}

	private updatePanel(): void {
		ROWS.forEach(([name], row) => {
			const samples = this.profiler.samples(name, PANEL_FRAMES);
			const summary = summarize(samples);
			COLUMNS.forEach((column, i) => {
				const cell = this.cells[row]?.[i];
				if (cell) cell.textContent = samples.length > 0 ? summary[column].toFixed(2) : "–";
			});
		});
		const { calls, triangles } = this.renderer.info.render;
		this.drawInfo.textContent = `${calls} chamadas · ${(triangles / 1000).toFixed(0)} mil triângulos · ${readHeap() ?? "–"} MB`;
	}
}

/** Memória JavaScript em uso (MB); só o Chrome e o Edge informam */
function readHeap(): number | null {
	const { memory } = performance as Performance & { memory?: { usedJSHeapSize: number } };
	return memory ? Math.round(memory.usedJSHeapSize / 1048576) : null;
}
