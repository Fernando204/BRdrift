"""Remixes phonk pesados das músicas das pistas: a melodia de cada uma no cowbell afinado, 808 estourado, bumbo de drift e
o instrumento que marca a original. Todos usam o mesmo arranjo; o que muda é a melodia, o tom, a batida e a assinatura.
"""
import numpy as np
from sintetizador import Song, lp

BATIDAS = {   # bumbo (2 compassos), palma, chimbal
    'drift': (('X..X..X...X..X..', 'X..X..X.X.X..Xx.'), '....X.......X...', 'xoxoxoxoxoxoxoxo'),
    'funk': (('X..X...xX..X....', 'X..X....X.x..X..'), '...x..X....x..X.', 'x.xxx.xxx.xxx.xx'),
    'arrastada': (('X.....X...X.....', 'X..X......X..X..'), '........X.......', 'x.x.xox.x.x.xoxx'),
}
R = {
    'circuito': dict(bpm=150, batida='drift', baixo=(-40, -38, -36, -36), sinal='brass', mel=[
        [(0, 12, 3), (3, 10, 3), (6, 8, 2), (8, 7, 4), (12, 3, 2), (14, 7, 2)], [(0, 5, 3), (3, 7, 3), (6, 10, 2), (8, 14, 4), (12, 10, 4)],
        [(0, 12, 3), (3, 15, 3), (6, 12, 2), (8, 10, 3), (11, 12, 5)], [(0, 7, 2), (2, 10, 2), (4, 12, 6), (10, 10, 2), (12, 7, 4)]]),
    'ilha': dict(bpm=138, batida='funk', baixo=(-39, -39, -34, -32), sinal='solo', mel=[
        [(0, 9, 2), (3, 12, 2), (6, 9, 2), (8, 16, 2), (10, 14, 2), (12, 12, 2), (14, 7, 2)], [(0, 9, 2), (3, 12, 2), (6, 17, 2), (8, 16, 3), (11, 14, 2), (13, 12, 3)],
        [(0, 17, 2), (3, 16, 2), (6, 14, 2), (8, 16, 2), (10, 14, 2), (12, 12, 2), (14, 14, 2)], [(0, 13, 3), (3, 13, 3), (6, 13, 2), (8, 14, 2), (10, 13, 2), (12, 8, 4)]]),
    'autodromo': dict(bpm=148, batida='drift', baixo=(-41, -41, -38, -36), sinal='guitar', mel=[
        [(0, 7, 6), (6, 10, 2), (8, 12, 4), (12, 10, 2), (14, 7, 2)], [(0, 5, 3), (3, 7, 3), (6, 5, 2), (8, 2, 8)], [(0, 5, 2), (2, 7, 2), (4, 10, 4), (8, 14, 6), (14, 12, 2)], [(0, 12, 4), (4, 10, 2), (6, 7, 2), (8, 12, 8)]]),
    'inferno': dict(bpm=136, batida='arrastada', baixo=(-31, -30, -31, -33), sinal='choir', mel=[
        [(0, 5, 6), (6, 6, 2), (8, 5, 4), (12, 3, 4)], [(0, 6, 8), (8, 3, 4), (12, 1, 4)], [(0, 5, 6), (6, 8, 2), (8, 12, 8)], [(0, 10, 6), (6, 8, 2), (8, 6, 4), (12, 3, 4)]]),
    'orbita': dict(bpm=132, batida='arrastada', baixo=(-33, -37, -30, -35), sinal='bell', mel=[
        [(0, 10, 6), (6, 8, 2), (8, 6, 4), (12, 5, 4)], [(0, 3, 10), (10, 5, 2), (12, 6, 4)], [(0, 10, 6), (6, 13, 2), (8, 15, 8)], [(0, 13, 4), (4, 12, 4), (8, 8, 8)]]),
    'neon': dict(bpm=156, batida='drift', baixo=(-40, -40, -32, -32, -37, -37, -30, -30), sinal='chip', mel=[
        [(0, 8, 4), (6, 11, 2), (10, 10, 6)], [(0, 8, 3), (3, 6, 3), (8, 3, 8)], [(0, 8, 4), (6, 11, 2), (10, 15, 6)], [(0, 13, 6), (8, 11, 8)],
        [(0, 11, 4), (6, 13, 2), (10, 11, 6)], [(0, 10, 3), (3, 8, 3), (8, 3, 8)], [(0, 6, 4), (6, 8, 2), (10, 10, 6)], [(0, 10, 4), (4, 13, 4), (8, 10, 8)]]),
    'show': dict(bpm=140, batida='drift', baixo=(-30, -40, -38, -35), sinal='lead', mel=[
        [(0, 5, 3), (3, 5, 3), (6, 3, 2), (8, 1, 3), (11, 3, 5)], [(0, 3, 3), (3, 3, 3), (6, 1, 2), (8, 0, 3), (11, 1, 5)],
        [(0, 5, 3), (3, 5, 3), (6, 3, 2), (8, 5, 3), (11, 10, 5)], [(0, 8, 3), (3, 8, 3), (6, 5, 2), (8, 3, 3), (11, 5, 5)]]),
    'sakura': dict(bpm=142, batida='arrastada', baixo=(-36, -40, -31, -35), sinal='flute', mel=[
        [(0, 0, 2), (2, 5, 2), (4, 7, 2), (6, 8, 2), (8, 7, 2), (10, 5, 2), (12, 1, 2), (14, 0, 2)], [(0, -4, 3), (3, 0, 3), (6, 1, 2), (8, 5, 3), (11, 1, 3), (14, 0, 2)],
        [(0, 5, 2), (2, 7, 2), (4, 8, 2), (6, 12, 2), (8, 13, 2), (10, 12, 2), (12, 8, 2), (14, 7, 2)], [(0, 8, 3), (3, 7, 3), (6, 5, 2), (8, 7, 4), (12, 1, 1), (13, 0, 1), (14, -4, 2)]]),
}
LONGO = {'guitar', 'choir'}


def remix(name):
    c = R[name]
    S = Song(name, c['bpm'], 54, 100 + len(name) * 7, reverb=1.7, wet=0.42, echo=3, sidechain=0.6); K = S.kit
    kicks, clap, hats = BATIDAS[c['batida']]
    mel, low, sig = c['mel'], c['baixo'], c['sinal']

    def bells(b, vol, dark=None, oct_=0, **kw):
        for st, n, _ in mel[b % len(mel)]:
            s = K('sino', n + oct_)
            S.put(lp(s, dark) if dark else s, b, st, vol, **kw)

    def signature(b, vol):
        r, bar = low[b % len(low)] + 12, round(S.bar, 4)
        if sig == 'choir': S.put(K('choir', (r + 12, r + 19, r + 24), bar), b, 0, vol * 0.75, rev=0.5)
        elif sig == 'guitar':
            for side in (-0.7, 0.7): S.put(K('guitar', r, bar, False, (0, 7, 12)), b, 0 if side < 0 else 0.12, vol * 0.62, pan=side, rev=0.1)
        else: S.play(sig, b, mel[b % len(mel)], vol * 0.72, rev=0.4, dly=0.25, pan=0.15)

    kick, snare, cl, hat, opened = K('kick', 44, 210, 0.2, 4.5), K('snare', 175, 0.14), K('clap', 0.13), K('hat'), K('hat', 0.1)
    for b in range(52):
        i = 0 if b < 4 else 1 if b < 8 else 2 if b < 24 else 3 if b < 32 else 4 if b < 48 else 5
        r = low[b % len(low)]
        if i in (0, 1):
            bells(b, 0.55 + 0.05 * b, 700 + 450 * b, rev=0.5, dly=0.25)
            S.put(K('pad', (r + 24, r + 31, r + 36), round(S.bar, 4), 600, 0.1), b, 0, 0.5, rev=0.4)
            if i: signature(b, 0.45); S.hits(cl, b, clap, 0.4, rev=0.4); S.hits(hat, b, 'x...x...x...x...', 0.22)
        elif i in (2, 4):
            last = b in (23, 47)
            S.kick(kick, b, kicks[b % 2] if not last else 'X..X..X.........', 1.05)
            S.hits(cl, b, clap, 0.85, rev=0.22); S.hits(snare, b, clap, 0.4, rev=0.15)
            S.hits(hat, b, hats, 0.32, pan=0.2)
            S.hits(opened, b, '..x...x...x...x.', 0.2, pan=-0.3)
            if b % 4 == 3:                                                 # rufada de chimbal em 1/32 no fim da frase
                for k in range(8): S.put(hat, b, 12 + k * 0.5, 0.16 + 0.03 * k, pan=0.3, bus='drums')
            # 808 estourado: segue o bumbo e escorrega na última nota
            hit = [k for k, x in enumerate(kicks[b % 2]) if x == 'X']
            for a, z in zip(hit, hit[1:] + [16]):
                S.put(K('grave', r, round((z - a) * S.step, 4), 12 if a == hit[-1] and b % 2 else 0), b, a, 0.85)
            bells(b, 0.8, rev=0.16, pan=-0.08)
            if i == 4 or b >= 16: bells(b, 0.26, oct_=7, rev=0.25, pan=0.4); signature(b, 0.55 if i == 2 else 0.72)
        elif i == 3:                                                       # meio: tudo mais lento e escuro, só a assinatura
            S.put(K('pad', (r + 24, r + 31, r + 36), round(S.bar, 4), 800, 0.1), b, 0, 0.7, rev=0.4)
            signature(b, 0.85); bells(b, 0.32, 1300, rev=0.6, dly=0.4)
            S.put(K('grave', r, round(S.bar * 0.9, 4), 0), b, 0, 0.5)
            S.hits(snare, b, '........X.......', 0.55, rev=0.5); S.hits(hat, b, 'x...x...x...x.xx', 0.24)
        else:
            bells(b, 0.6 * (52 - b) / 4, 2600 - 500 * (b - 48), rev=0.6, dly=0.4)
            if b == 48: S.put(K('grave', r, 2.6, 0), b, 0, 0.9)
    for b in (7, 31): S.hits(snare, b, 'x...x...x.x.xxxx', 0.6, rev=0.2); S.put(K('riser', round(S.bar, 4)), b, 0, 0.5)
    for b in (8, 16, 32, 40, 48): S.put(K('impact', 0.9), b, 0, 0.85, rev=0.2, bus='drums')
    if name == 'show':
        for b in (7, 31, 47): S.put(K('cheer', round(3 * S.bar, 4)), b, 0, 0.35, rev=0.3)
    if name in ('inferno', 'sakura'):
        for b in range(8, 48): S.hits(K('taiko'), b, 'X.......x..x....', 0.4 if not 24 <= b < 32 else 0.8, rev=0.3)
    # fita velha: chiado e estalos de vinil na introdução e no meio
    n = int(8 * S.bar * 44100); g = np.random.default_rng(3)
    dust = lp(g.standard_normal(n) * 0.012 + (g.random(n) > 0.99985) * g.standard_normal(n) * 0.5, 5000)
    for b in (0, 24): S.put(dust, b, 0, 1.0)
    S.drop, S.peso = 8, 3.0
    return S


REMIXES = {n: (lambda n=n: remix(n)) for n in R}
