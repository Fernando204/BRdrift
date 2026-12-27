"""Gera as músicas das pistas: python tools/musicas/gerar.py [pasta dos WAV] [--phonk | --pesado | --batidao] [nome ...]

--phonk gera os remixes (remixes.py) no lugar das originais; --pesado gera a segunda leva, mais agressiva (pesados.py), e --batidao a mesma
leva com pancada curta no lugar do 808 comprido.
Escreve <pasta>/<nome>.wav e marcas.json (BPM, compasso do drop, duração: usados na montagem dos trailers).
Os MP3 do jogo (assets/music) saem dos WAV por tools/musicas/mp3.py, que roda no Python do Blender.
"""
import json, os, sys, time
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from scipy.io import wavfile
from musicas import MUSICAS
from pesados import BATIDOES, PESADOS
from remixes import REMIXES
from sintetizador import SR

VERSOES = {'': MUSICAS, '--phonk': REMIXES, '--pesado': PESADOS, '--batidao': BATIDOES}


def render(job):
    name, folder, versao = job
    t0 = time.time()
    song = VERSOES[versao][name]()
    out = song.master() if versao == '' else song.master(getattr(song, 'nivel', -11.5), song.peso)
    wavfile.write(os.path.join(folder, name + '.wav'), SR, (out * 32767).astype(np.int16))
    return name, dict(bpm=song.bpm, bar=song.bar, bars=song.bars, drop=song.drop, seconds=round(len(out) / SR, 2)), round(time.time() - t0, 1), round(20 * np.log10(np.sqrt(np.mean(out ** 2))), 1), float(np.abs(out).max())


if __name__ == '__main__':
    versao = next((a for a in sys.argv if a in VERSOES and a), '')
    if versao:
        sys.argv.remove(versao)
    folder = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), 'wav')
    names = sys.argv[2:] or list(MUSICAS)
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, 'marcas.json')
    marks = json.load(open(path)) if os.path.exists(path) else {}
    with ProcessPoolExecutor(int(os.environ.get('PROCESSOS', 4))) as pool:                      # 4 de cada vez: cada música usa ~1 GB
        for name, info, secs, rms, peak in pool.map(render, [(n, folder, versao) for n in names]):
            marks[name] = info
            print(f'{name:10} {info["seconds"]:6.1f} s  {info["bpm"]} BPM  RMS {rms} dB  pico {peak:.2f}  ({secs} s)', flush=True)
    json.dump(marks, open(path, 'w'), indent=1)
