import type * as THREE from "three";
import { expect, it, vi } from "vitest";
import { skipRepeatedUniforms } from "../../src/render/uniformCache";

it("listas repetidas não chegam à placa; valor novo, outro programa e matrizes soltas chegam", () => {
	const gl = { uniform2fv: vi.fn(), uniform4fv: vi.fn(), uniformMatrix4fv: vi.fn() };
	const { uniform4fv, uniformMatrix4fv } = gl;
	skipRepeatedUniforms({ getContext: () => gl } as unknown as THREE.WebGLRenderer);
	const [here, there] = [{}, {}];
	// o Three.js reaproveita a mesma lista, com outro conteúdo
	const values = new Float32Array(32);
	gl.uniformMatrix4fv(here, false, values);
	gl.uniformMatrix4fv(here, false, values);
	expect(uniformMatrix4fv).toHaveBeenCalledTimes(1);
	values[20] = 1;
	gl.uniformMatrix4fv(here, false, values);
	gl.uniformMatrix4fv(there, false, values);
	expect(uniformMatrix4fv).toHaveBeenCalledTimes(3);
	const single = new Float32Array(16);
	gl.uniformMatrix4fv(here, false, single);
	gl.uniformMatrix4fv(here, false, single);
	expect(uniformMatrix4fv).toHaveBeenCalledTimes(5);
	gl.uniform4fv(here, [1, 2, 3, 4]);
	gl.uniform4fv(here, [1, 2, 3, 4]);
	expect(uniform4fv).toHaveBeenCalledTimes(1);
});
