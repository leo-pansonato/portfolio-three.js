import * as THREE from "three";

/** Do chão para o sol (unitário), no mundo; muda com o céu, e os shaders guardam este mesmo objeto */
export const sunDirection = new THREE.Vector3(1, 1, 1).normalize();

/** Luz do sol e do céu espalhada por fumaça e poeira (linear); também muda com o céu */
export const airLight = { sun: new THREE.Color(1.17, 0.7, 0.47), sky: new THREE.Color(0.42, 0.35, 0.47) };
