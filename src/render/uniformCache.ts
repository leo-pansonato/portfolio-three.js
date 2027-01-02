import type * as THREE from "three";

type Values = Float32Array | Int32Array | number[];

/** O último valor enviado a cada uniforme; o local é de um programa só */
type Sent = WeakMap<WebGLUniformLocation, Float32Array>;

/** Guarda o valor e diz se ele é o mesmo da última vez */
function isRepeated(sent: Sent, location: WebGLUniformLocation, values: Values): boolean {
	const last = sent.get(location);
	if (last?.length !== values.length) {
		sent.set(location, Float32Array.from(values));
		return false;
	}
	let same = true;
	for (let i = 0; i < values.length; i++) {
		if (last[i] === values[i]) continue;
		last[i] = values[i];
		same = false;
	}
	return same;
}

/**
 * O Three.js reenvia as listas de valores (matrizes das sombras, cascatas, bocas do túnel) a cada material, mesmo iguais.
 * No iPhone, cada comando gráfico passa para outro processo e é traduzido lá: os repetidos param aqui.
 */
export function skipRepeatedUniforms(renderer: THREE.WebGLRenderer): void {
	const gl = renderer.getContext() as WebGL2RenderingContext;
	const sent: Sent = new WeakMap();
	const vectors2 = gl.uniform2fv.bind(gl);
	const vectors4 = gl.uniform4fv.bind(gl);
	const matrices = gl.uniformMatrix4fv.bind(gl);
	gl.uniform2fv = (location: WebGLUniformLocation | null, values: Values) => {
		if (location && !isRepeated(sent, location, values)) vectors2(location, values);
	};
	gl.uniform4fv = (location: WebGLUniformLocation | null, values: Values) => {
		if (location && !isRepeated(sent, location, values)) vectors4(location, values);
	};
	gl.uniformMatrix4fv = (location: WebGLUniformLocation | null, transpose: boolean, values: Values) => {
		// as matrizes soltas mudam a cada objeto, e dessas o Three.js já cuida
		if (values.length === 16) matrices(location, transpose, values);
		else if (location && !isRepeated(sent, location, values)) matrices(location, transpose, values);
	};
}
