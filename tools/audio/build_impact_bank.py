"""
Gera o banco de batidas e raspagens da lataria a partir de gravações reais marcadas no JSON de configuração.

Batidas: cada som soma uma ou mais partes (`file`, `start`, `end`, `gain`, `lowpass` em Hz), começa no ataque da primeira
e termina em esmaecimento. Todas ficam com o mesmo nível de pico curto (RMS de 50 ms): a força é decidida no jogo.
Raspagens: os trechos em que o metal desliza são nivelados, emendados em potência constante e viram um laço, com sobra
igual ao próprio laço dos dois lados, para um atraso do codificador AAC não abrir a emenda.

As gravações ficam em <diretório>/<item do archive.org>/<arquivo>, como em `sources`.

Uso: python build_impact_bank.py <config.json> <diretório das gravações> <diretório de saída>
Requer numpy, scipy e imageio-ffmpeg (ferramenta de autoria; não entra no bundle).
"""

import json
import os
import sys
import tempfile

import numpy as np
from scipy.io import wavfile
from scipy.ndimage import uniform_filter1d
from scipy.signal import butter, sosfiltfilt

from build_engine_bank import ffmpeg

SAMPLE_RATE = 48000
PADDING = 0.1
ATTACK = 0.003
SEAM = 0.09
PEAK = 0.97
# RMS (dBFS) do trecho mais forte de uma batida e médio de uma raspagem
IMPACT_LEVEL = -10
SCRAPE_LEVEL = -18


def seconds(value):
    return int(round(value * SAMPLE_RATE))


def load(path):
    with tempfile.TemporaryDirectory() as tmp:
        wav = os.path.join(tmp, "src.wav")
        ffmpeg("-i", path, "-ac", "1", "-ar", str(SAMPLE_RATE), "-c:a", "pcm_f32le", wav)
        _, data = wavfile.read(wav)
    return data.astype(np.float64)


def filtered(x, cutoff, kind):
    return sosfiltfilt(butter(1, cutoff, kind, fs=SAMPLE_RATE, output="sos"), x)


def envelope(x, window):
    return np.sqrt(np.maximum(uniform_filter1d(x * x, seconds(window), mode="nearest"), 1e-12))


def cut(source, part):
    x = source[seconds(part["start"]) : seconds(part["end"])]
    if "lowpass" in part:
        x = filtered(x, part["lowpass"], "low")
    return x * part.get("gain", 1)


def make_impact(audio, impact):
    clips = [cut(audio(part["file"]), part) for part in impact["parts"]]
    y = np.zeros(max(map(len, clips)))
    for clip in clips:
        # as partes batem juntas: todas começam no próprio ataque
        onset = np.argmax(np.abs(clip) > 0.1 * np.max(np.abs(clip)))
        clip = clip[max(0, onset - seconds(ATTACK)) :]
        y[: len(clip)] += clip
    y = filtered(y, 35, "high")
    fade_in, fade_out = seconds(ATTACK), seconds(impact["fade"])
    y[:fade_in] *= np.linspace(0, 1, fade_in)
    y[-fade_out:] *= np.cos(np.linspace(0, np.pi / 2, fade_out)) ** 2
    y *= 10 ** (IMPACT_LEVEL / 20) / np.max(envelope(y, 0.05))
    # o estalo do ataque passa do teto: arredondado, não cortado
    return np.where(np.abs(y) < 0.6, y, np.sign(y) * (0.6 + 0.37 * np.tanh((np.abs(y) - 0.6) / 0.37)))


def make_scrape(audio, scrape):
    x = audio(scrape["file"])
    loop = None
    fade = seconds(SEAM)
    ramp = np.linspace(0, np.pi / 2, fade)
    for start, end in scrape["pieces"]:
        piece = x[seconds(start) : seconds(end)]
        piece = piece / envelope(piece, 0.12) ** scrape["leveling"]
        if loop is None:
            loop = piece
            continue
        seam = loop[-fade:] * np.cos(ramp) + piece[:fade] * np.sin(ramp)
        loop = np.concatenate([loop[:-fade], seam, piece[fade:]])
    loop[:fade] = loop[:fade] * np.sin(ramp) + loop[-fade:] * np.cos(ramp)
    loop = loop[:-fade]
    # filtra o laço dando a volta, para a emenda continuar inteira
    turns = filtered(filtered(np.tile(loop, 3), scrape["lowpass"], "low"), 90, "high")
    loop = turns[len(loop) : 2 * len(loop)]
    return loop * 10 ** (SCRAPE_LEVEL / 20) / np.sqrt(np.mean(loop**2))


def main():
    config_path, source_dir, out_dir = sys.argv[1:4]
    with open(config_path, encoding="utf-8") as fp:
        config = json.load(fp)
    files = {}

    def audio(name):
        if name not in files:
            files[name] = load(os.path.join(source_dir, config["sources"][name]))
        return files[name]

    pieces, impacts, scrapes, offset = [], {}, {}, 0.0

    def append(clip):
        nonlocal offset
        pieces.append(clip)
        offset += len(clip) / SAMPLE_RATE

    silence = np.zeros(seconds(PADDING))
    for name, variations in config["impacts"].items():
        impacts[name] = []
        for impact in variations:
            clip = make_impact(audio, impact)
            append(silence)
            impacts[name].append({"start": offset, "end": offset + len(clip) / SAMPLE_RATE})
            append(clip)
    append(silence)
    for name, scrape in config["scrapes"].items():
        loop = make_scrape(audio, scrape)
        extra = seconds(PADDING)
        append(loop[-extra:])
        scrapes[name] = {"start": offset, "end": offset + len(loop) / SAMPLE_RATE}
        append(loop)
        append(loop[:extra])

    sprite = np.concatenate(pieces)
    assert np.max(np.abs(sprite)) <= PEAK, "banco satura: baixe os níveis"
    os.makedirs(out_dir, exist_ok=True)
    name = config["name"]
    audio_path = os.path.join(out_dir, f"{name}.m4a")
    with tempfile.TemporaryDirectory() as tmp:
        wav = os.path.join(tmp, "sprite.wav")
        wavfile.write(wav, SAMPLE_RATE, (sprite * 32767).astype(np.int16))
        ffmpeg("-i", wav, "-c:a", "aac", "-b:a", config["bitrate"], audio_path)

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
