"""Legendas dos trailers (PNG 1920x1080 com transparência) e a trilha do trailer geral, um trecho da música de cada pista.

python artes.py <pasta dos WAV> <pasta de saída>
"""
import json, os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy.io import wavfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [os.path.join(HERE, '..', 'projeto'), os.path.join(HERE, '..', '..', 'tools', 'musicas')]
WAV, OUT = sys.argv[1:3]
os.makedirs(OUT, exist_ok=True)
W, H = 1920, 1080

# só as funções de texto do trailer antigo (o resto do arquivo gera as artes dele)
src = open(os.path.join(HERE, '..', 'projeto', 'assets.py'), encoding='utf8').read().split('# ------------------------------------------------------------------ logo')[0]
src = src.replace("os.makedirs(OUT, exist_ok=True)", '').replace("OUT = ", "_OUT = ")
ns = {'__file__': os.path.join(HERE, '..', 'projeto', 'assets.py')}
exec(compile(src, 'assets.py', 'exec'), ns)
font, shear, spaced, text_width = ns['font'], ns['shear'], ns['spaced'], ns['text_width']

roteiro = json.load(open(os.path.join(HERE, 'roteiro.json'), encoding='utf8'))
rgb = lambda h: tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))


def finish(layer, name, dark=170, blur=16):
    """Sombra suave atrás do texto, para ler sobre qualquer cena."""
    a = layer.getchannel('A')
    shadow = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    shadow.putalpha(a.filter(ImageFilter.GaussianBlur(blur)).point(lambda v: min(dark, int(v * 1.7))))
    Image.alpha_composite(shadow, layer).save(os.path.join(OUT, name + '.png'))


def words(layer, xy, text, f, fill, k=0.18):
    l, t, r, b = f.getbbox(text)
    im = Image.new('RGBA', (r - l + 8, b - t + 8), (0, 0, 0, 0))
    ImageDraw.Draw(im).text((4 - l, 4 - t), text, font=f, fill=fill)
    im = shear(im, k)
    layer.alpha_composite(im, (int(xy[0]), int(xy[1])))
    return im.width, im.height


def blank():
    return Image.new('RGBA', (W, H), (0, 0, 0, 0))


for id_, p in roteiro['pistas'].items():
    cor = rgb(p['cor'])
    im = blank(); d = ImageDraw.Draw(im)
    size = 128
    while font(size, 'Bold Condensed').getlength(p['nome'].upper()) > 1500: size -= 4
    _, h = words(im, (138, 742), p['nome'].upper(), font(size, 'Bold Condensed'), (255, 255, 255, 255))
    d.polygon([(118, 742), (130, 742), (130 - 40, 742 + h + 92), (118 - 40, 742 + h + 92)], fill=cor + (255,))
    spaced(d, (132, 742 + h + 12), p['lugar'].upper(), font(34, 'SemiBold'), (226, 231, 240, 255), 5)
    # nota musical desenhada (a fonte do título não tem esse símbolo)
    x, y = 130, 742 + h + 66
    d.ellipse([x, y + 18, x + 13, y + 28], fill=cor + (255,)); d.rectangle([x + 10, y, x + 13, y + 23], fill=cor + (255,)); d.polygon([(x + 13, y), (x + 23, y + 8), (x + 23, y + 14), (x + 13, y + 7)], fill=cor + (255,))
    d.text((x + 34, y - 3), p['musica'], font=font(32, 'SemiBold'), fill=cor + (255,))
    finish(im, 'pista_' + id_)

for id_, nome in roteiro['carros'].items():
    im = blank(); f = font(58, 'Bold Condensed')
    w = f.getlength(nome.upper())
    words(im, (W - 120 - w - 20, 916), nome.upper(), f, (255, 255, 255, 255), 0.18)
    d = ImageDraw.Draw(im)
    d.rectangle([W - 120 - w - 8, 984, W - 128, 989], fill=(255, 90, 62, 255))
    finish(im, 'carro_' + id_, 190, 14)

for key, (big, small) in roteiro['textos'].items():
    im = blank(); d = ImageDraw.Draw(im); f = font(150, 'Bold Condensed')
    l, t, r, b = f.getbbox(big)
    words(im, ((W - (r - l)) / 2 - 14, 440), big, f, (255, 255, 255, 255))
    if small:
        fs = font(44, 'SemiBold')
        spaced(d, ((W - text_width(small, fs, 8)) / 2, 612), small, fs, (255, 150, 110, 255), 8)
    finish(im, 'texto_' + key, 200, 22)

# contorno escuro nas bordas do quadro
yy, xx = np.mgrid[0:H, 0:W]
r = np.hypot((xx - W / 2) / (W / 2), (yy - H / 2) / (H / 2))
v = np.zeros((H, W, 4), np.uint8); v[..., 3] = np.clip((r - 0.72) / 0.7, 0, 1) ** 1.5 * 170
Image.fromarray(v).save(os.path.join(OUT, 'vinheta.png'))

# ------------------------------------------------------------------ trilhas
marks = json.load(open(os.path.join(WAV, 'marcas.json')))
load = lambda n: (lambda s: (s[0], s[1].astype(np.float64) / 32768))(wavfile.read(os.path.join(WAV, n + '.wav')))


def piece(name, start_bar, seconds, fin=0.004, fout=0.05):
    sr, x = load(name)
    i = int(start_bar * marks[name]['bar'] * sr)
    y = x[i:i + int(seconds * sr)].copy()
    a, b = int(fin * sr), int(fout * sr)
    y[:a] *= np.linspace(0, 1, a)[:, None]; y[-b:] *= np.linspace(1, 0, b)[:, None]
    return y


SR = 44100
import importlib
Kit = importlib.import_module('sintetizador').Kit
K = Kit(5); boom = K('impact', 0.7)
fps = roteiro['fps']
for name, t in json.load(open(os.path.join(OUT, 'tempos.json'))).items():
    out = np.zeros((int(t['total'] / fps * SR) + 1, 2))
    for i, s in enumerate(t['musica']):
        y = piece(s['id'], s['compasso'], s['quadros'] / fps, fout=s['fade'])
        a = int(s['inicio'] / fps * SR)
        y = y[:len(out) - a]
        out[a:a + len(y)] += y
        if i:                                              # troca de música: a pancada cobre a emenda
            m = min(len(boom), len(out) - a)
            out[a:a + m] += boom[:m, None] * 0.38
    out *= 0.92 / max(0.92, np.abs(out).max())
    wavfile.write(os.path.join(OUT, name + '.wav'), SR, (out * 32767).astype(np.int16))
print('artes e trilhas prontas em', OUT)
