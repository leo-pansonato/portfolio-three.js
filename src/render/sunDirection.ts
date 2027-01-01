import * as THREE from "three";

/** Do chão para o sol (unitário), no mundo; muda com o céu, e os shaders guardam este mesmo objeto */
export const sunDirection = new THREE.Vector3(1, 1, 1).normalize();
