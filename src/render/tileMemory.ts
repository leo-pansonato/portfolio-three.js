import * as THREE from "three";

/** O que o Three.js guarda de um alvo */
interface TargetProperties {
	__webglFramebuffer?: WebGLFramebuffer;
	__webglMultisampledFramebuffer?: WebGLFramebuffer;
}

/**
 * Avisa a placa de vídeo que as amostras e a profundidade do alvo que acabou de ser desenhado não serão lidas. As placas de
 * celular desenham numa memória pequena e interna: sem o aviso, copiam tudo isso para a memória do aparelho a cada quadro.
 * O Three.js só o dá nos óculos da Meta. Chamar logo depois de desenhar, antes de trocar de alvo.
 */
export function discardSamples(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget): void {
	const gl = renderer.getContext() as WebGL2RenderingContext;
	const properties = renderer.properties.get(target) as TargetProperties;
	const samples = properties.__webglMultisampledFramebuffer;
	if (samples) {
		renderer.state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, samples);
		gl.invalidateFramebuffer(gl.DRAW_FRAMEBUFFER, SAMPLES);
	} else if (!target.depthTexture && properties.__webglFramebuffer) {
		renderer.state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, properties.__webglFramebuffer);
		gl.invalidateFramebuffer(gl.DRAW_FRAMEBUFFER, DEPTH);
	}
}

/** `COLOR_ATTACHMENT0` e `DEPTH_ATTACHMENT` */
const SAMPLES = [0x8ce0, 0x8d00];
const DEPTH = [0x8d00];

/** Extensão que o TypeScript ainda não descreve */
interface ProvokingVertex {
	readonly FIRST_VERTEX_CONVENTION_WEBGL: number;
	provokingVertexWEBGL(mode: number): void;
}

/**
 * Nos aparelhos da Apple, tirar o valor `flat` do último vértice, que é o padrão do WebGL, obriga a refazer os índices a
 * cada desenho. Aqui ele é sempre igual nos três vértices: pode vir do primeiro.
 */
export function useFirstVertex(renderer: THREE.WebGLRenderer): void {
	const extension = renderer.getContext().getExtension("WEBGL_provoking_vertex") as ProvokingVertex | null;
	extension?.provokingVertexWEBGL(extension.FIRST_VERTEX_CONVENTION_WEBGL);
}
