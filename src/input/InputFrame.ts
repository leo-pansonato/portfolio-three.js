/** De onde veio o volante: analógico do controle; tecla ou botão, tudo ou nada; ou o dedo e a inclinação do celular */
export type SteerSource = "stick" | "keys" | "touch";

/**
 * Contrato `InputFrame` (ARCHITECTURE §5): comandos do motorista, normalizados e independentes de dispositivo.
 * Dono: InputManager, que o reescreve uma vez por quadro antes da física; os consumidores só leem.
 * Todos os passos de física de um quadro leem o mesmo valor.
 */
export interface InputFrame {
	/** Acelerador (0–1) */
	throttle: number;
	/** Freio / ré (0–1) */
	brake: number;
	/** Volante (−1 esquerda, +1 direita) */
	steer: number;
	/** Por onde se vira, ou se virou por último: quem dirige o carro suaviza cada um a seu modo */
	steerBy: SteerSource;
	handbrake: boolean;
	boost: boolean;
}

/** Olhar livre da câmera (mouse, dedo e analógico direito), atualizado uma vez por quadro pelo InputManager */
export interface LookInput {
	/** Movimento do mouse ou do dedo desde o quadro anterior (px) */
	deltaX: number;
	deltaY: number;
	/** Esse movimento vale para a câmera: ponteiro travado ou dedo na pista */
	dragging: boolean;
	/** Sem movimento, a câmera externa também volta para trás do carro: no toque não há um botão para isso */
	returning: boolean;
	/** Taxa do analógico, positiva olhando para a direita (rad/s) */
	yawRate: number;
	/** Taxa do analógico, positiva olhando para cima (rad/s) */
	pitchRate: number;
	/** Passos de zoom desde o quadro anterior (roda do mouse; positivo afasta, um entalhe ≈ 1) */
	zoomSteps: number;
	/** Tempo desde o último movimento do mouse com o ponteiro travado ou do analógico fora da zona morta (s) */
	secondsSinceMove: number;
}

export function createInputFrame(): InputFrame {
	return { throttle: 0, brake: 0, steer: 0, steerBy: "stick", handbrake: false, boost: false };
}

export function createLookInput(): LookInput {
	return {
		deltaX: 0,
		deltaY: 0,
		dragging: false,
		returning: false,
		yawRate: 0,
		pitchRate: 0,
		zoomSteps: 0,
		secondsSinceMove: 0,
	};
}
