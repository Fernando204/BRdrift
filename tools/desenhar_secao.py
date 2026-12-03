"""Desenha o corte lateral (segmentos) salvo por secao() (blender/scripts/importados/comum.py) num PNG com grade de 10 cm.

Uso:  python tools/desenhar_secao.py <pontos.npy> <saida.png> [y_min y_max]
A frente do carro (y negativo no Blender) fica à esquerda; linhas mais escuras a cada 50 cm.
"""
import sys
import numpy as np
from PIL import Image, ImageDraw

pts = np.load(sys.argv[1])
y0, y1 = (float(sys.argv[3]), float(sys.argv[4])) if len(sys.argv) > 4 else (-2.6, 2.6)
esc, z1 = 300, 1.6
W, H = int((y1 - y0) * esc), int(z1 * esc) + 20
im = Image.new('RGB', (W, H), 'white')
d = ImageDraw.Draw(im)
for i, g in enumerate(np.arange(np.floor(y0 * 10) / 10, y1 + 1e-6, 0.1)):
    X = (g - y0) * esc
    forte = abs(g * 2 - round(g * 2)) < 1e-6
    d.line([(X, 0), (X, H)], fill=(170, 170, 255) if forte else (225, 225, 240))
    if forte:
        d.text((X + 2, 2), '%.1f' % g, fill=(0, 0, 200))
for g in np.arange(0, z1 + 1e-6, 0.1):
    Y = H - 10 - g * esc
    forte = abs(g * 2 - round(g * 2)) < 1e-6
    d.line([(0, Y), (W, Y)], fill=(170, 170, 255) if forte else (225, 225, 240))
    if forte:
        d.text((2, Y - 12), '%.1f' % g, fill=(0, 0, 200))
for (ya, za), (yb, zb) in pts.reshape(-1, 2, 2):
    d.line([((ya - y0) * esc, H - 10 - za * esc), ((yb - y0) * esc, H - 10 - zb * esc)], fill=(0, 0, 0))
im.save(sys.argv[2])
print(sys.argv[2], len(pts), 'segmentos')
