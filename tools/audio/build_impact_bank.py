"""
Gera o banco de batidas e raspagens da lataria, em estéreo, a partir de gravações reais marcadas no JSON de configuração.

Batidas: cada som soma camadas (`parts`): impacto, lataria, cacos. Cada camada é nivelada pelo seu trecho mais forte
(RMS de 50 ms) e entra com `gain` (dB), `delay` (s) depois do impacto, `pan` (−1 a 1) e, se preciso, `lowpass`,
`highpass` (Hz) ou `presence` (dB de realce acima de 2,5 kHz). O som pronto fica no mesmo nível dos outros por um limitador com antecipação, que preserva o ataque.
Raspagens: cada camada é um laço próprio, dos trechos em que o metal desliza, nivelados e emendados em potência constante;
as camadas mais curtas se repetem dentro da primeira. O laço leva sobra igual a ele mesmo dos dois lados, para um atraso
do codificador AAC não abrir a emenda.

As gravações ficam em <diretório>/<nome em `sources`>.<extensão qualquer>; o JSON diz de onde veio cada uma.

Uso: python build_impact_bank.py <config.json> <diretório das gravações> <diretório de saída>
Requer numpy, scipy e imageio-ffmpeg (ferramenta de autoria; não entra no bundle).
"""

import glob
import json
import os
import sys
import tempfile

import numpy as np
from scipy.io import wavfile
from scipy.ndimage import minimum_filter1d, uniform_filter1d
from scipy.signal import butter, sosfiltfilt

from build_engine_bank import ffmpeg

SAMPLE_RATE = 48000
PADDING = 0.1
ATTACK = 0.002
SEAM = 0.09
# folga para o AAC, que passa um pouco do pico
CEILING = 0.88
# antecipação e recuperação do limitador (s)
LOOKAHEAD, RELEASE = 0.0015, 0.05
# início do realce de agudos (Hz)
PRESENCE = 2500
# RMS (dBFS) do trecho mais forte de uma batida e médio de uma raspagem
IMPACT_LEVEL = -11
SCRAPE_LEVEL = -20


def seconds(value):
    return int(round(value * SAMPLE_RATE))


def decibels(value):
    return 10 ** (value / 20)


def load(directory, name):
    path = glob.glob(os.path.join(glob.escape(directory), f"{name}.*"))[0]
    with tempfile.TemporaryDirectory() as tmp:
        wav = os.path.join(tmp, "src.wav")
        ffmpeg("-i", path, "-ac", "2", "-ar", str(SAMPLE_RATE), "-c:a", "pcm_f32le", wav)
        _, data = wavfile.read(wav)
    return data.astype(np.float64)


def filtered(x, cutoff, kind):
    return sosfiltfilt(butter(2, cutoff, kind, fs=SAMPLE_RATE, output="sos"), x, axis=0)


def shaped(x, part):
    if "lowpass" in part:
        x = filtered(x, part["lowpass"], "low")
    if "highpass" in part:
        x = filtered(x, part["highpass"], "high")
    if "presence" in part:
        x = x + (decibels(part["presence"]) - 1) * filtered(x, PRESENCE, "high")
    return x


def panned(x, pan):
    angle = (pan + 1) * np.pi / 4
    return x * np.sqrt(2) * np.array([np.cos(angle), np.sin(angle)])


def envelope(x, window):
    power = uniform_filter1d(np.mean(x * x, axis=1), seconds(window), mode="nearest")
    return np.sqrt(np.maximum(power, 1e-12))


def limit(x):
    """Limitador com antecipação: abaixa o trecho em volta do pico em vez de deformar a onda"""
    needed = np.minimum(1, CEILING / np.maximum(np.max(np.abs(x), axis=1), 1e-9))
    window = 2 * seconds(LOOKAHEAD) + 1
    gain = minimum_filter1d(needed, window)
    keep = np.exp(-1 / seconds(RELEASE))
    for i in range(1, len(gain)):
        gain[i] = min(gain[i], 1 - (1 - gain[i - 1]) * keep)
    gain = uniform_filter1d(gain, seconds(LOOKAHEAD), mode="nearest")
    return x * gain[:, None], 20 * np.log10(gain.min())


def make_impact(audio, impact):
    layers = []
    for part in impact:
        x = shaped(audio(part["file"])[seconds(part["start"]) : seconds(part["end"])], part)
        level = np.max(np.abs(x), axis=1)
        onset = np.argmax(level > 0.1 * level.max())
        x = x[max(0, onset - seconds(ATTACK)) :].copy()
        fade = int(part.get("fade", 0.4) * len(x))
        x[: seconds(ATTACK)] *= np.linspace(0, 1, seconds(ATTACK))[:, None]
        x[-fade:] *= np.cos(np.linspace(0, np.pi / 2, fade))[:, None] ** 2
        x *= decibels(part.get("gain", 0)) / np.max(envelope(x, 0.05))
        layers.append((seconds(part.get("delay", 0)), panned(x, part.get("pan", 0))))
    y = np.zeros((max(delay + len(x) for delay, x in layers), 2))
    for delay, x in layers:
        y[delay : delay + len(x)] += x
    y = filtered(y, 30, "high")
    return limit(y * decibels(IMPACT_LEVEL) / np.max(envelope(y, 0.05)))


def make_loop(x, layer):
    x = shaped(x, layer)
    fade = seconds(SEAM)
    ramp = np.linspace(0, np.pi / 2, fade)[:, None]
    loop = None
    for start, end in layer["pieces"]:
        piece = x[seconds(start) : seconds(end)]
        piece = piece / envelope(piece, 0.12)[:, None] ** layer.get("leveling", 0.8)
        if loop is None:
            loop = piece.copy()
            continue
        seam = loop[-fade:] * np.cos(ramp) + piece[:fade] * np.sin(ramp)
        loop = np.concatenate([loop[:-fade], seam, piece[fade:]])
    loop[:fade] = loop[:fade] * np.sin(ramp) + loop[-fade:] * np.cos(ramp)
    loop = loop[:-fade]
    return panned(loop / np.sqrt(np.mean(loop**2)), layer.get("pan", 0)) * decibels(layer.get("gain", 0))


def make_scrape(audio, layers):
    loops = [make_loop(audio(layer["file"]), layer) for layer in layers]
    length = len(loops[0])
    mix = loops[0].copy()
    for loop in loops[1:]:
        # estica até um número inteiro de voltas (poucos por cento), para todas as camadas fecharem juntas
        turns = max(1, round(length / len(loop)))
        position = np.arange(length) * turns * len(loop) / length % len(loop)
        for channel in range(2):
            mix[:, channel] += np.interp(position, np.arange(len(loop) + 1), np.append(loop[:, channel], loop[0, channel]))
    return mix * decibels(SCRAPE_LEVEL) / np.sqrt(np.mean(mix**2))


def main():
    config_path, source_dir, out_dir = sys.argv[1:4]
    with open(config_path, encoding="utf-8") as fp:
        config = json.load(fp)
    files = {}

    def audio(name):
        if name not in files:
            assert name in config["sources"], f"{name} sem origem em sources"
            files[name] = load(source_dir, name)
        return files[name]

    pieces, impacts, scrapes, offset = [], {}, {}, 0.0

    def append(clip):
        nonlocal offset
        pieces.append(clip)
        offset += len(clip) / SAMPLE_RATE

    silence = np.zeros((seconds(PADDING), 2))
    for name, variations in config["impacts"].items():
        impacts[name] = []
        for index, impact in enumerate(variations):
            clip, reduction = make_impact(audio, impact)
            print(f"{name} {index + 1}: {len(clip) / SAMPLE_RATE:.2f} s, limitador {reduction:.1f} dB")
            append(silence)
            impacts[name].append({"start": offset, "end": offset + len(clip) / SAMPLE_RATE})
            append(clip)
    append(silence)
    for name, layers in config["scrapes"].items():
        loop = make_scrape(audio, layers)
        extra = seconds(PADDING)
        append(loop[-extra:])
        scrapes[name] = {"start": offset, "end": offset + len(loop) / SAMPLE_RATE}
        append(loop)
        append(loop[:extra])

    sprite = np.concatenate(pieces)
    assert np.max(np.abs(sprite)) < 1, "banco satura: baixe os níveis"
    os.makedirs(out_dir, exist_ok=True)
    name = config["name"]
    audio_path = os.path.join(out_dir, f"{name}.m4a")
    with tempfile.TemporaryDirectory() as tmp:
        wav = os.path.join(tmp, "sprite.wav")
        wavfile.write(wav, SAMPLE_RATE, sprite.astype(np.float32))
        ffmpeg("-i", wav, "-c:a", "aac", "-b:a", config["bitrate"], "-cutoff", "20000", audio_path)

    def rounded(span):
        return {key: round(value, 6) for key, value in span.items()}

    manifest = {
        "audio": f"{name}.m4a",
        "impacts": {key: [rounded(span) for span in spans] for key, spans in impacts.items()},
        "scrapes": {key: rounded(span) for key, span in scrapes.items()},
    }
    with open(os.path.join(out_dir, f"{name}.json"), "w", encoding="utf-8") as fp:
        json.dump(manifest, fp, indent="\t")
        fp.write("\n")
    print(f"banco {offset:.1f} s, {os.path.getsize(audio_path) / 1024:.0f} KiB")


if __name__ == "__main__":
    main()
