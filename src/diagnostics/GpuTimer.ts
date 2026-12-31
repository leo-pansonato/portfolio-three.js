/** Consultas em voo: o resultado demora alguns quadros */
const POOL_SIZE = 6;

/** Constantes de EXT_disjoint_timer_query_webgl2, que o TypeScript não tipa */
interface TimerExtension {
	TIME_ELAPSED_EXT: number;
	GPU_DISJOINT_EXT: number;
}

/**
 * Tempo da placa de vídeo entre `begin` e `end`, sem esperar por ela: os resultados saem em `poll`.
 * Sem a extensão (Firefox e Safari costumam não oferecer), não mede nada.
 */
export default class GpuTimer {
	private readonly extension: TimerExtension | null;
	private readonly free: WebGLQuery[] = [];
	private readonly pending: WebGLQuery[] = [];
	private active = false;

	constructor(private readonly gl: WebGL2RenderingContext) {
		this.extension = gl.getExtension("EXT_disjoint_timer_query_webgl2") as TimerExtension | null;
		if (this.extension) for (let i = 0; i < POOL_SIZE; i++) this.free.push(gl.createQuery());
	}

	get available(): boolean {
		return this.extension !== null;
	}

	begin(): void {
		const query = this.free.pop();
		if (!this.extension || !query) return;
		this.gl.beginQuery(this.extension.TIME_ELAPSED_EXT, query);
		this.pending.push(query);
		this.active = true;
	}

	end(): void {
		if (!this.extension || !this.active) return;
		this.gl.endQuery(this.extension.TIME_ELAPSED_EXT);
		this.active = false;
	}

	/** Entrega os tempos já prontos (ms), do mais antigo ao mais novo */
	poll(onResult: (time: number) => void): void {
		const { extension, gl, pending } = this;
		if (!extension) return;
		// a placa mudou de frequência ou dormiu: o que estava em voo não vale
		const disjoint = gl.getParameter(extension.GPU_DISJOINT_EXT) as boolean;
		while (pending.length > 0 && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) {
			const query = pending.shift()!;
			if (!disjoint) onResult((gl.getQueryParameter(query, gl.QUERY_RESULT) as number) / 1e6);
			this.free.push(query);
		}
	}
}
