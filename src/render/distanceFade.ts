/**
 * Troca entre níveis de detalhe sem salto: os dois são desenhados por um trecho, cada um em parte dos pontos da tela.
 * `hiddenByFade(surgimento, sumiço)` diz se este ponto é do outro nível; quem surge ocupa exatamente os que quem some deixa.
 */
export const FADE_GLSL = /* glsl */ `
	bool hiddenByFade(float shown, float gone) {
		// ruído de gradiente intercalado (Jimenez): pontos bem espalhados na tela
		float dot_ = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
		return dot_ >= shown || dot_ < gone;
	}
`;
