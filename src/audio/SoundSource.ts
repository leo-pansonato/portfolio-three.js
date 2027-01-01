import { Hearing, OPEN } from "./SoundStage";

/** Constante de tempo das mudanças de nível, abafamento e lado (s): some o degrau entre quadros e na troca de câmera */
const MOVE_TIME = 0.05;

/** Um som no palco: abafamento, nível e lado, em nós nativos do Web Audio */
export default class SoundSource {
	readonly input: BiquadFilterNode;
	private readonly gain: GainNode;
	private readonly panner: StereoPannerNode;
	private readonly current: Hearing = { gain: 0, cutoff: OPEN, pan: 0 };

	constructor(
		private readonly context: AudioContext,
		destination: AudioNode,
	) {
		this.input = context.createBiquadFilter();
		this.input.type = "lowpass";
		this.input.Q.value = 0;
		this.input.frequency.value = OPEN;
		// um valor por bloco basta, e custa menos que recalcular o filtro a cada amostra
		this.input.frequency.automationRate = "k-rate";
		this.gain = context.createGain();
		this.gain.gain.value = 0;
		this.panner = context.createStereoPanner();
		this.input.connect(this.gain).connect(this.panner).connect(destination);
	}

	/** Chamado por quadro; mudança imperceptível não mexe nos nós */
	place({ gain, cutoff, pan }: Readonly<Hearing>): void {
		const { current } = this;
		const now = this.context.currentTime;
		if (Math.abs(gain - current.gain) > 0.005) {
			current.gain = gain;
			this.gain.gain.setTargetAtTime(gain, now, MOVE_TIME);
		}
		if (Math.abs(cutoff / current.cutoff - 1) > 0.01) {
			current.cutoff = cutoff;
			this.input.frequency.setTargetAtTime(cutoff, now, MOVE_TIME);
		}
		if (Math.abs(pan - current.pan) > 0.005) {
			current.pan = pan;
			this.panner.pan.setTargetAtTime(pan, now, MOVE_TIME);
		}
	}
}
