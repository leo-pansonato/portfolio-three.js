import type { VehicleDefinition } from "../../data/vehicles";
import type { TimeSummary } from "../../diagnostics/FrameProfiler";
import type { ProbeResult } from "../../diagnostics/SlownessProbe";
import type { InputFrame } from "../../input/InputFrame";
import type { UnitSettings } from "../../settings/units";
import type DriverAssists from "../../vehicle/assists/DriverAssists";
import type { VehicleSettings } from "../../vehicle/VehicleSettings";
import type { VehicleTelemetry } from "../../vehicle/VehicleTelemetry";

/** Medição de desempenho dos últimos segundos */
export interface PerformanceReading {
	/** Tempo de cada etapa (ms); null = sem medida nesta máquina ou ainda */
	readonly rows: readonly { readonly label: string; readonly summary: TimeSummary | null }[];
	readonly drawCalls: number;
	readonly triangles: number;
	/** Memória JavaScript em uso (MB); null fora do Chrome e do Edge */
	readonly heapMB: number | null;
	/** Atraso do som (ms); null fora do Safari e do iPhone */
	readonly soundDelayMs: number | null;
	/** Passo do teste de lentidão em curso; null fora dele */
	readonly probing: string | null;
	/** Passos prontos do último teste */
	readonly probe: readonly ProbeResult[];
	/** Largura e altura da imagem (px) */
	readonly resolution: readonly [number, number];
}

/** O que as páginas leem; o jogo troca as referências e nada é copiado */
export interface TelemetrySource {
	telemetry: Readonly<VehicleTelemetry>;
	definition: Readonly<VehicleDefinition>;
	assists: Readonly<DriverAssists>;
	/** Eletrônica e câmbio escolhidos para o carro */
	settings: Readonly<VehicleSettings>;
	input: Readonly<InputFrame>;
	/** Posição do carro no mundo (m) */
	position: Readonly<{ x: number; y: number; z: number }>;
	units: UnitSettings;
	readPerformance(): PerformanceReading;
}

export type Paint = (source: Readonly<TelemetrySource>) => void;

interface Listener {
	readonly paint: Paint;
	/** Tempo entre pinturas (s); 0 = todo quadro */
	readonly interval: number;
	elapsed: number;
}

/** Entrega as leituras aos elementos da página aberta, cada um no seu ritmo, sem render do React */
export default class TelemetryFeed {
	private listeners: Listener[] = [];

	/** @returns cancela a assinatura */
	subscribe(paint: Paint, interval: number): () => void {
		const listener = { paint, interval, elapsed: interval };
		this.listeners.push(listener);
		return () => {
			this.listeners = this.listeners.filter((other) => other !== listener);
		};
	}

	update(dt: number, source: Readonly<TelemetrySource>): void {
		const listeners = this.listeners;
		for (let i = 0; i < listeners.length; i++) {
			const listener = listeners[i];
			listener.elapsed += dt;
			if (listener.elapsed < listener.interval) continue;
			listener.elapsed = 0;
			listener.paint(source);
		}
	}
}
