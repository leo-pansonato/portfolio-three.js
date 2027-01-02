import type * as THREE from "three";

/** O sol e os mapas de sombra dele, como `LightingManager` os deixa a cada quadro */
export interface SunShadows {
	readonly sun: { readonly direction: THREE.Vector3; readonly intensity: number };
	readonly lights: readonly THREE.DirectionalLight[];
	/** Distância da câmera em que cada mapa acaba (m) */
	readonly splits: readonly number[];
}
