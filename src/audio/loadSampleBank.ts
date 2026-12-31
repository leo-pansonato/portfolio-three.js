/** Busca o manifesto e o áudio do banco (relativo ao manifesto) e decodifica na taxa do contexto */
export async function loadSampleBank<T extends { audio: string }>(
	context: BaseAudioContext,
	url: string,
	parse: (data: unknown) => T,
): Promise<{ bank: T; buffer: AudioBuffer }> {
	const manifestUrl = new URL(url, document.baseURI);
	const response = await fetch(manifestUrl);
	if (!response.ok) throw new Error(`HTTP ${response.status}`);
	const bank = parse(await response.json());
	const audio = await fetch(new URL(bank.audio, manifestUrl));
	if (!audio.ok) throw new Error(`HTTP ${audio.status} em ${bank.audio}`);
	return { bank, buffer: await context.decodeAudioData(await audio.arrayBuffer()) };
}
