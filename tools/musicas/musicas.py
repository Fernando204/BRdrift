"""As músicas das pistas do BR-Drift: composições originais, uma por pista, cada uma com o clima do lugar.

Cada função devolve a Song pronta; `drop` é o compasso em que a música abre (os trailers cortam nele).
Semitons a partir do lá4: -12 = lá3, -24 = lá2... Acordes e escalas estão comentados pelo nome.
"""
from sintetizador import Song

up = lambda notes, k: [(s, n + k, l) for s, n, l in notes]
tri = lambda root, minor=True: (root, root + (3 if minor else 4), root + 7)


def sec(bar, *marks):
    """Índice da seção em que o compasso está e o compasso dentro dela."""
    i = max(k for k, m in enumerate(marks) if bar >= m)
    return i, bar - marks[i]


def circuito():
    """Volta Rápida · eurobeat de dia de sol: baixo no contratempo, metais e solo. Lá menor, 156 BPM."""
    S = Song('circuito', 156, 58, 11, reverb=1.3, wet=0.4, sidechain=0.35); K = S.kit
    prog = [(-4, False), (-2, False), (0, True), (0, True), (-4, False), (-2, False), (3, False), (-5, False)]      # F G Am Am F G C E
    hook = [[(0, 12, 3), (3, 10, 3), (6, 8, 2), (8, 7, 4), (12, 3, 2), (14, 7, 2)], [(0, 5, 3), (3, 7, 3), (6, 10, 2), (8, 14, 4), (12, 10, 4)],
            [(0, 12, 3), (3, 15, 3), (6, 12, 2), (8, 10, 3), (11, 12, 5)], [(0, 7, 2), (2, 10, 2), (4, 12, 6), (10, 10, 2), (12, 7, 4)],
            [(0, 12, 3), (3, 10, 3), (6, 8, 2), (8, 7, 4), (12, 8, 2), (14, 10, 2)], [(0, 14, 3), (3, 12, 3), (6, 10, 2), (8, 14, 4), (12, 17, 4)],
            [(0, 19, 6), (6, 15, 2), (8, 14, 3), (11, 12, 5)], [(0, 11, 6), (6, 14, 2), (8, 16, 3), (11, 19, 5)]]
    verse = [[(0, 0, 2), (4, 3, 2), (6, 0, 2), (10, 7, 4)], [(0, 5, 2), (4, 2, 2), (6, 5, 2), (10, 10, 4)], [(0, 7, 2), (4, 3, 2), (6, 0, 2), (10, 3, 4)], [(0, 7, 4), (6, 10, 2), (8, 7, 6)]]
    for b in range(56):
        s, k = sec(b, 0, 8, 16, 32, 40, 56)
        root, mi = prog[b % 8]
        low = root - 36 if root > -3 else root - 24
        if s == 0:
            S.play('pluck', b, [(i, root + [0, 7, 12, 15 if mi else 16][i // 2 % 4], 2) for i in range(0, 16, 2)], 0.8 + k * 0.04, dly=0.4, rev=0.3)
            if k >= 4: S.kick(K('kick'), b, 'x...x...x...x...', 0.75)
        else:
            if s != 3 or k >= 4:
                S.kick(K('kick'), b, 'X...x...X...x...', 0.95)
                S.hits(K('clap'), b, '....x.......x...', 0.75, rev=0.2)
                S.hits(K('hat', 0.07), b, '..x...x...x...x.', 0.34, pan=0.2)
                S.hits(K('hat'), b, 'x.ox.ox.ox.oxoxo', 0.22, pan=-0.25)
            S.play('synthbass', b, [(i, low + (12 if i % 8 == 6 else 0), 1.7) for i in range(2, 16, 4)] + [(i, low, 1.0) for i in (3, 7, 11, 15)], 0.6, (1100,))
        ch = tri(root - 12, mi)
        if s in (1, 2, 4): S.hits(K('stab', ch), b, '..x..x....x..x..', 0.34, rev=0.25)
        if s == 1: S.play('chip', b, verse[b % 4], 0.42, dly=0.35, pan=0.15)
        if s in (2, 4):
            S.play('brass', b, hook[b % 8], 0.75, rev=0.25, dly=0.15)
            if s == 4 or k >= 8: S.play('lead', b, up(hook[b % 8], 12), 0.24, rev=0.3, pan=0.3), S.play('lead', b, up(hook[b % 8], 0), 0.3, rev=0.3, pan=-0.3)
        if s == 3:
            S.put(K('pad', ch + (root,), S.bar, 2200, 0.05), b, 0, 0.5, rev=0.4)
            S.play('solo', b, hook[(b + 4) % 8], 0.6, rev=0.35, dly=0.3)
        if s == 4 and k >= 8 and b % 2: S.play('solo', b, [(12 + i, [12, 15, 19, 24][i], 1.2) for i in range(4)], 0.35, rev=0.3)
    for b in (7, 15, 39): S.hits(K('snare'), b, 'o.o.o.o.xxxxXXXX', 0.55, rev=0.2)
    for b in (6, 38): S.put(K('riser', round(2 * S.bar, 4)), b, 0, 0.35)
    for b in (8, 16, 40, 56): S.put(K('impact'), b, 0, 0.6, rev=0.2, bus='drums'), S.put(K('crash'), b, 0, 0.5, bus='drums')
    S.put(K('stab', tri(-12) + (0, 12), 1.2), 56, 0, 0.8, rev=0.6)
    S.drop = 16
    return S


def ilha():
    """Maré de Lado · funk carioca com cowbell de phonk: a batida brasileira da Ilha do Drift. Fá# menor, 130 BPM."""
    S = Song('ilha', 130, 50, 22, reverb=1.5, wet=0.4, sidechain=0.3); K = S.kit
    A = [(0, -3, 2), (3, 0, 2), (6, -3, 2), (8, 4, 2), (10, 2, 2), (12, 0, 2), (14, -5, 2)]
    B = [(0, -3, 2), (3, 0, 2), (6, 5, 2), (8, 4, 3), (11, 2, 2), (13, 0, 3)]
    C = [(0, 5, 2), (3, 4, 2), (6, 2, 2), (8, 4, 2), (10, 2, 2), (12, 0, 2), (14, 2, 2)]
    D = [(0, 1, 3), (3, 1, 3), (6, 1, 2), (8, 2, 2), (10, 1, 2), (12, -4, 4)]
    mel, roots = [A, B, C, D], [-39, -39, -34, -32]                                                            # F#m F#m Bm C#
    for b in range(48):
        s, k = sec(b, 0, 8, 24, 32, 48)
        m, r = mel[b % 4], roots[b % 4]
        full = s in (1, 3)
        if s == 0 or s == 2:
            for st, n, _ in m: S.put(K('cowbell', n - 12), b, st, 0.32 + 0.03 * k, rev=0.5, dly=0.2, pan=-0.1)
            S.put(K('pad', (r + 24, r + 31, r + 36, r + 39 if b % 4 < 3 else r + 40), round(S.bar, 4), 1100, 0.1), b, 0, 0.55, rev=0.4)
        if s == 0 and k >= 4: S.hits(K('tom', 150, 0.12), b, '...x..x....x..x.', 0.35, rev=0.2), S.hits(K('clap'), b, '....x.......x...', 0.4, rev=0.3)
        if full or (s == 2 and k >= 4):
            v = 1 if full else 0.6
            S.kick(K('kick', 46, 170, 0.2, 2.6), b, 'X..x...xX..x....' if b % 2 else 'X..x....X.x.....', 1.0 * v)     # tamborzão
            S.hits(K('snare', 210, 0.09), b, '...x..x....x..x.' if b % 4 != 3 else '...x..x....x.xxx', 0.55 * v, rev=0.12)
            S.hits(K('clap'), b, '....x.......x...', 0.6 * v, rev=0.25)
            S.hits(K('tom', 240, 0.07), b, '..x..x....x..x.x', 0.32 * v, pan=0.35, rev=0.1)
            S.hits(K('tom', 165, 0.11), b, 'x.....x..x....x.', 0.3 * v, pan=-0.35, rev=0.1)
            S.hits(K('hat'), b, 'x.x.x.x.x.x.x.x.' if k < 8 else 'xoxoxoxoxoxoxoxo', 0.28 * v, pan=0.2)
        if full:
            for st, n, _ in m: S.put(K('cowbell', n), b, st, 0.62, rev=0.2, pan=-0.12)
            if k >= 8:
                for st, n, _ in m: S.put(K('cowbell', n + 7), b, st, 0.22, rev=0.3, pan=0.35)
                S.hits(K('stab', (r + 24, r + 27 if b % 4 < 3 else r + 28, r + 31, r + 36)), b, 'x.....x...x.....', 0.4, rev=0.3)
            S.play('sub', b, [(0, r, 3), (3, r, 4), (8, r, 2.6), (11, r + (12 if b % 2 else 7), 4.5)], 0.8, (3.2,))
            if s == 3: S.play('lead', b, up([(0, m[0][1], 6), (6, m[2][1], 2), (8, m[3][1], 8)], 0), 0.26, rev=0.4, pan=0.1)
    for b in (7, 31): S.hits(K('snare'), b, 'x...x...x.x.xxxx', 0.6, rev=0.2), S.put(K('riser', round(S.bar, 4)), b, 0, 0.45)
    for b in (8, 16, 32, 40, 48): S.put(K('impact'), b, 0, 0.7, rev=0.2, bus='drums')
    S.put(K('cowbell', -3, 0.3), 48, 0, 0.8, rev=0.7, dly=0.6)
    S.drop = 8
    return S


def autodromo():
    """Reta dos Boxes · rock de corrida: guitarras, bateria de verdade e solo. Mi menor, 148 BPM."""
    S = Song('autodromo', 148, 54, 33, reverb=1.2, wet=0.35); K = S.kit
    prog, E = [0, 0, 3, 5, 0, 0, 8, 10], -29                                                                   # E5 E5 G5 A5 E5 E5 C5 D5
    riff = 'X.oX.oX.X.oX.XoX'
    solo = [[(0, 7, 6), (6, 10, 2), (8, 12, 4), (12, 10, 2), (14, 7, 2)], [(0, 5, 3), (3, 7, 3), (6, 5, 2), (8, 2, 8)], [(0, 5, 2), (2, 7, 2), (4, 10, 4), (8, 14, 6), (14, 12, 2)], [(0, 12, 4), (4, 10, 2), (6, 7, 2), (8, 12, 8)],
            [(0, 14, 3), (3, 12, 3), (6, 10, 2), (8, 7, 4), (12, 10, 4)], [(0, 12, 2), (2, 10, 2), (4, 7, 2), (6, 5, 2), (8, 7, 8)], [(0, 15, 6), (6, 14, 2), (8, 10, 8)], [(0, 14, 4), (4, 17, 4), (8, 21, 2), (10, 19, 2), (12, 17, 4)]]
    for b in range(52):
        s, k = sec(b, 0, 4, 12, 20, 28, 36, 52)
        p = prog[b % 8]
        root = E + p - (12 if p > 7 else 0)
        chorus = s in (2, 4, 5)
        if s == 0:
            S.hits(K('hat', 0.05), b, 'x...x...x...x...', 0.4)
            if k >= 2: S.hits(K('tom', 95), b, 'x.x.x.x.x.xxxxxx', 0.35, rev=0.2)
        elif s == 3:
            S.kick(K('kick', 50, 150, 0.16), b, 'X.....x.X.......', 0.9); S.hits(K('snare'), b, '........X.......', 0.8, rev=0.35)
            S.hits(K('hat', 0.05), b, 'x...x...x...x...', 0.3)
        else:
            S.kick(K('kick', 50, 150, 0.16), b, 'X..x..x.X.x...x.' if b % 2 else 'X.....x.X.x.....', 0.95)
            S.hits(K('snare', 185, 0.15), b, '....X.......X...' if b % 8 != 7 else '....X...X.X.XXXX', 0.85, rev=0.22)
            S.hits(K('hat', 0.09 if chorus else 0.03), b, 'x.x.x.x.x.x.x.x.', 0.33, pan=0.25)
        for side in (-0.75, 0.75):                                                                             # duas guitarras, uma de cada lado
            d = 0.0 if side < 0 else 0.12
            if s in (0, 1):
                for i, c in enumerate(riff):
                    if c != '.': S.put(K('guitar', root, 0.16, True, (0, 7)), b, i + d, 0.62 if c == 'X' else 0.42, pan=side)
                if b % 4 == 3: S.put(K('guitar', root, 0.5, False), b, 12 + d, 0.42, pan=side)
            elif chorus:
                for st, ln in ((0, 6), (6, 4), (10, 6)): S.put(K('guitar', root, round(ln * S.step, 4), False), b, st + d, 0.46, pan=side, rev=0.08)
            else:
                S.put(K('guitar', root, round(S.bar, 4), False, (0, 7), 3.0), b, d, 0.34, pan=side, rev=0.3)
        if s: S.play('synthbass', b, [(i, root - 12 if root - 12 >= -44 else root, 1.8) for i in range(0, 16, 2)], 0.42, (700,))
        if s == 2 or s == 5 and k >= 8:
            S.play('lead', b, [(0, p + 7 - 12, 6), (6, p + 10 - 12, 4), (10, p + 12 - 12, 6)], 0.36, rev=0.35)
        if s in (3, 4) or s == 5 and k >= 8: S.play('solo', b, solo[b % 8], 0.62, rev=0.35, dly=0.3)
        if s == 5 and k < 8: S.put(K('choir', (root + 24, root + 31, root + 36), round(S.bar, 4)), b, 0, 0.35, rev=0.4)
    for b in (4, 12, 28, 36, 44, 52): S.put(K('crash', 1.1), b, 0, 0.65, bus='drums')
    for side in (-0.75, 0.75): S.put(K('guitar', E, 2.4, False), 52, 0, 0.5, pan=side, rev=0.3)
    S.put(K('kick'), 52, 0, 0.9, bus='drums')
    S.drop = 12
    return S


def inferno():
    """Caldeira · metal industrial: guitarra em ré frígio, bigorna e coro no meio da lava. 138 BPM."""
    S = Song('inferno', 138, 50, 44, reverb=2.2, wet=0.5, sidechain=0.2); K = S.kit
    D = -31
    riffs = [[(0, 0), (2, 0), (3, 0), (6, 1), (8, 0), (10, 0), (11, 0), (14, 3)], [(0, 0), (2, 0), (3, 0), (6, 1), (8, 0), (10, 6), (12, 5), (14, 1)]]
    chords = [(0, 7, 12), (1, 8, 13), (0, 7, 12), (-2, 5, 10)]                                                 # Dm Eb Dm C
    mel = [[(0, 5, 6), (6, 6, 2), (8, 5, 4), (12, 3, 4)], [(0, 6, 8), (8, 3, 4), (12, 1, 4)], [(0, 5, 6), (6, 8, 2), (8, 12, 8)], [(0, 10, 6), (6, 8, 2), (8, 6, 4), (12, 3, 4)]]
    for b in range(48):
        s, k = sec(b, 0, 8, 24, 32, 48)
        c = chords[b % 4]
        if s == 0:
            S.put(K('choir', tuple(D + 12 + n for n in c), round(S.bar, 4)), b, 0, 0.7, rev=0.6)
            S.hits(K('taiko'), b, 'X.....x.X...x.x.' if k >= 4 else 'X.......x.......', 0.75, rev=0.35)
            if k >= 4: S.hits(K('anvil'), b, '....x.......x...', 0.3, rev=0.5, pan=0.3)
        if s in (1, 3) or (s == 2 and k >= 6):
            S.kick(K('kick', 45, 190, 0.18, 3.2), b, 'X.xx..x.X.xx..x.' if s == 3 or k >= 8 else 'X..x..x.X..x....', 0.95)
            S.hits(K('snare', 165, 0.18), b, '....X.......X...', 0.85, rev=0.3)
            S.hits(K('anvil'), b, '..x...x...x...x.' if s == 3 else '......x.......x.', 0.24, pan=0.45, rev=0.3)
            S.hits(K('hat', 0.03), b, 'xoxoxoxoxoxoxoxo', 0.24, pan=-0.3)
            for side in (-0.8, 0.8):
                d = 0 if side < 0 else 0.12
                for i, (st, n) in enumerate(riffs[b % 2]):
                    nxt = riffs[b % 2][i + 1][0] if i < 7 else 16
                    S.put(K('guitar', D + n, round((nxt - st) * S.step, 4), n == 0, (0, 7) if n in (6, 1) else (0, 7, 12)), b, st + d, 0.6 if n == 0 else 0.5, pan=side)
            S.play('reese', b, [(st, D + n - (12 if D + n > -31 else 0), 2) for st, n in riffs[b % 2]], 0.42)
        if (s == 1 and k >= 8) or s == 3:
            S.play('lead', b, up(mel[b % 4], 0), 0.36, (3500,), rev=0.4, pan=-0.1)
            S.put(K('choir', tuple(D + 12 + n for n in c), round(S.bar, 4)), b, 0, 0.42, rev=0.5)
        if s == 3 and k >= 8: S.play('solo', b, up(mel[b % 4], 12), 0.32, rev=0.4, dly=0.2, pan=0.2)
        if s == 2:
            S.put(K('pad', tuple(D + 12 + n for n in c), round(S.bar, 4), 700, 0.1), b, 0, 0.9, rev=0.4)
            S.hits(K('taiko'), b, 'X..x..x.X..x.xxx' if k >= 4 else 'X.....x.x.......', 0.8, rev=0.3)
            S.play('bell', b, [(0, mel[b % 4][0][1], 14), (8, mel[b % 4][-1][1], 8)], 0.4, rev=0.6, dly=0.3)
    for b in (6, 30): S.put(K('riser', round(2 * S.bar, 4)), b, 0, 0.45, rev=0.2)
    for b in (0, 8, 16, 32, 40, 48): S.put(K('impact', 1.1), b, 0, 0.9, rev=0.4, bus='drums')
    S.put(K('choir', (D + 12, D + 19, D + 24), 2.4), 48, 0, 0.9, rev=0.6)
    S.drop = 8
    return S


def orbita():
    """Gravidade Zero · synthwave espacial: arpejo sem fim, coro e lead largo. Dó menor, 118 BPM."""
    S = Song('orbita', 118, 46, 55, reverb=3.0, wet=0.6, echo=3, sidechain=0.55); K = S.kit
    chords = [(-9, -6, -2, 5), (-13, -9, -6, -2), (-6, -2, 1, 8), (-11, -7, -4, 3)]                             # Cm9 Ab Eb Bb
    roots = [-33, -37, -30, -35]
    mel = [[(0, 10, 6), (6, 8, 2), (8, 6, 4), (12, 5, 4)], [(0, 3, 10), (10, 5, 2), (12, 6, 4)], [(0, 10, 6), (6, 13, 2), (8, 15, 8)], [(0, 13, 4), (4, 12, 4), (8, 8, 8)]]
    for b in range(44):
        s, k = sec(b, 0, 8, 24, 30, 44)
        c, r = chords[b % 4], roots[b % 4]
        arp = [c[0], c[1], c[2], c[3], c[2] + 12, c[3], c[2], c[1]]
        cut = 1400 + 350 * k if s == 0 else 4200 if s != 2 else 1800
        S.play('pluck', b, [(i, arp[i % 8] + (12 if i >= 8 and b % 2 else 0), 2.2) for i in range(16)], 0.36, (min(cut, 4200),), dly=0.45, rev=0.3, pan=0.25 if b % 2 else -0.25)
        S.put(K('pad', c, round(S.bar + 0.3, 4), 1300 if s in (0, 2) else 2000, 0.4), b, 0, 0.6, rev=0.5)
        if s in (1, 3):
            S.kick(K('kick', 47, 140, 0.22), b, 'X...x...X...x...', 0.95)
            S.hits(K('snare', 180, 0.2), b, '....X.......X...', 0.7, rev=0.55)
            S.hits(K('hat', 0.03), b, 'x.x.x.x.x.x.x.xo', 0.26, pan=0.2)
            S.hits(K('hat', 0.1), b, '..x...x...x...x.', 0.2, pan=-0.2)
            S.play('synthbass', b, [(i, r + (12 if i % 4 == 2 else 0), 1.6) for i in range(16) if i % 4], 0.5, (850,))
            if k >= 8 or s == 3: S.play('lead', b, mel[b % 4], 0.48, (4600,), rev=0.5, dly=0.35)
        if s == 0 and k >= 4 or s == 2: S.play('bell', b, [(n[0], n[1] + 12, max(n[2], 8)) for n in mel[b % 4][:3]], 0.3, rev=0.8, dly=0.5)
        if s in (2, 3): S.put(K('choir', tuple(n + 12 for n in c[:3]), round(S.bar, 4)), b, 0, 0.35, rev=0.6)
    for b in (6, 28): S.put(K('riser', round(2 * S.bar, 4)), b, 0, 0.35, rev=0.3)
    for b in (15, 37): S.hits(K('tom', 120, 0.25), b, '........x.x.x.xx', 0.6, rev=0.4)
    for b in (8, 16, 30, 44): S.put(K('impact', 1.0), b, 0, 0.6, rev=0.5, bus='drums')
    S.put(K('pad', chords[0], 2.6, 2000, 0.02), 44, 0, 0.8, rev=0.6)
    S.drop = 16
    return S


def neon():
    """Setor 9 · drum and bass cyberpunk na rua molhada: reese, break picado e letreiro piscando. Fá menor, 172 BPM."""
    S = Song('neon', 172, 66, 66, reverb=1.8, wet=0.45, echo=3, sidechain=0.3); K = S.kit
    roots = [-28, -32, -25, -30]                                                                               # Fm Db Ab Eb
    minor = [True, False, False, False]
    mel = [[(0, 8, 4), (6, 11, 2), (10, 10, 6)], [(0, 8, 3), (3, 6, 3), (8, 3, 8)], [(0, 8, 4), (6, 11, 2), (10, 15, 6)], [(0, 13, 6), (8, 11, 8)],
           [(0, 11, 4), (6, 13, 2), (10, 11, 6)], [(0, 10, 3), (3, 8, 3), (8, 3, 8)], [(0, 6, 4), (6, 8, 2), (10, 10, 6)], [(0, 10, 4), (4, 13, 4), (8, 10, 8)]]
    for b in range(64):
        s, k = sec(b, 0, 16, 32, 40, 64)
        i = b // 2 % 4
        r = roots[i]
        ch = tri(r + 24, minor[i]) + (r + 34 + (0 if minor[i] else 1),)
        drums = s in (1, 3)
        if b % 2 == 0: S.put(K('pad', ch, round(2 * S.bar, 4), 1000 if not drums else 1500, 0.15), b, 0, 0.55, rev=0.4)
        if s in (0, 2) or k >= 8:
            S.play('chip', b, [(j, ch[[0, 2, 1, 3, 2, 1, 3, 2][j // 2]] + 12, 1.4) for j in range(0, 16, 2)], 0.2 if drums else 0.42, dly=0.5, rev=0.2, pan=0.4 if b % 2 else -0.4)
        if s == 0 and k >= 8: S.hits(K('hat'), b, 'x.xox.xox.xox.xo', 0.22), S.hits(K('kick', 52, 170, 0.12), b, 'X...............', 0.6)
        if drums:
            S.kick(K('kick', 52, 180, 0.12, 2.6), b, 'X.........X.....' if b % 2 == 0 else 'X.........X..x..', 1.0)
            S.hits(K('snare', 205, 0.11, 9500), b, '....X.......X...' if b % 8 != 7 else '....X..x.x..X.xx', 0.9, rev=0.15)
            S.hits(K('snare', 230, 0.05), b, '.......o.o.....o', 0.4, pan=0.2)
            S.hits(K('hat'), b, 'x.xxx.xxx.xxx.xx', 0.27, pan=-0.2)
            S.hits(K('hat', 0.08), b, '..x...x...x...x.', 0.22, pan=0.3)
            pat = [(0, r, 5), (6, r, 2), (8, r + 12, 1.5), (10, r, 6)] if b % 2 == 0 else [(0, r, 3), (4, r + 3, 2), (6, r, 4), (11, r - 2, 2), (13, r, 3)]
            S.play('reese', b, pat, 0.62, (600 if k < 8 else 850,))
        if drums and (k >= 8): S.play('lead', b, mel[b % 8], 0.38, (5200,), rev=0.35, dly=0.3)
        if s == 2: S.play('bell', b, [(n[0], n[1], 10) for n in mel[b % 8]], 0.42, rev=0.7, dly=0.4)
    for b in (14, 38): S.put(K('riser', round(2 * S.bar, 4)), b, 0, 0.45)
    for b in (15, 39): S.hits(K('snare'), b, 'x.x.x.x.xxxxXXXX', 0.5, rev=0.2)
    for b in (16, 24, 40, 48, 56, 64): S.put(K('impact', 0.7), b, 0, 0.65, rev=0.2, bus='drums')
    S.put(K('reese', -28, 2.0), 64, 0, 0.7, rev=0.4)
    S.drop = 16
    return S


def show():
    """Casa Cheia · eletrônica de arena: palmas, torcida e um refrão para o ginásio inteiro cantar. Sol menor, 128 BPM."""
    S = Song('show', 128, 50, 77, reverb=2.4, wet=0.5, sidechain=0.65); K = S.kit
    prog = [(-6, False), (-4, False), (-2, True), (1, False)]                                                  # Eb F Gm Bb
    hook = [[(0, 5, 3), (3, 5, 3), (6, 3, 2), (8, 1, 3), (11, 3, 5)], [(0, 3, 3), (3, 3, 3), (6, 1, 2), (8, 0, 3), (11, 1, 5)],
            [(0, 5, 3), (3, 5, 3), (6, 3, 2), (8, 5, 3), (11, 10, 5)], [(0, 8, 3), (3, 8, 3), (6, 5, 2), (8, 3, 3), (11, 5, 5)]]
    for b in range(48):
        s, k = sec(b, 0, 8, 16, 32, 36, 40, 48)
        root, mi = prog[b % 4]
        ch = tri(root - 12, mi) + (root,)
        low = root - 36 if root > -5 else root - 24
        build = s in (1, 4)
        if s == 0:
            S.hits(K('clap'), b, 'x...x...x...x.x.', 0.6, rev=0.5); S.hits(K('taiko', 70, 0.3), b, 'X..x..x.X..x..x.', 0.5, rev=0.3)
            S.play('pluck', b, hook[b % 4], 0.45, (1500 + 300 * k,), rev=0.4, dly=0.3)
        if s in (1, 3, 4):
            S.put(K('pad', ch, round(S.bar, 4), 1600 if s != 4 else 2600, 0.05), b, 0, 0.7, rev=0.4)
            S.play('bell', b, up(hook[b % 4], 12), 0.28, rev=0.5, dly=0.3)
        if build:
            n = k if s == 4 else k // 2
            S.hits(K('snare', 200, 0.1), b, ['x...x...x...x...', 'x...x...x...x...', 'x.x.x.x.x.x.x.x.', 'xxxxxxxxXXXXXXXX'][min(n, 3)], 0.42 + 0.06 * n, rev=0.2)
            if n < 3: S.kick(K('kick'), b, 'x...x...x...x...', 0.7)
        if s in (2, 5):
            S.kick(K('kick', 48, 190, 0.24, 3.0), b, 'X...X...X...X...', 1.0)
            S.hits(K('clap'), b, '....X.......X...', 0.8, rev=0.35)
            S.hits(K('hat', 0.08), b, '..x...x...x...x.', 0.36, pan=0.15)
            for st, _, ln in hook[b % 4]: S.put(K('stab', ch + (root + 12,), round(ln * S.step, 4), 6500), b, st, 0.62, rev=0.35)
            S.play('lead', b, hook[b % 4], 0.62, (7000,), rev=0.35, dly=0.2)
            if k >= 8 or s == 5: S.play('lead', b, up(hook[b % 4], 12), 0.3, (8000,), rev=0.4, pan=0.25)
            S.play('synthbass', b, [(st, low, ln * 0.95) for st, _, ln in hook[b % 4]], 0.7, (1300,))
            S.play('sub', b, [(st, low, ln * 0.95) for st, _, ln in hook[b % 4]], 0.45)
    for b, l in ((12, 4), (36, 4)): S.put(K('riser', round(l * S.bar, 4)), b, 0, 0.5, rev=0.2)
    for b in (0, 15, 24, 39, 47): S.put(K('cheer', round(3 * S.bar, 4)), b, 0, 0.4, rev=0.4)
    for b in (16, 24, 40, 48): S.put(K('impact', 0.9), b, 0, 0.7, rev=0.3, bus='drums'), S.put(K('crash'), b, 0, 0.5, bus='drums')
    S.put(K('stab', (-14, -11, -7, -2, 10), 1.4, 6500), 48, 0, 0.9, rev=0.6)
    S.drop = 16
    return S


def sakura():
    """Pétalas na Pista · koto, flauta de bambu e taiko sobre batida de drift. Escala in de lá, 144 BPM (meio tempo)."""
    S = Song('sakura', 144, 54, 88, reverb=2.4, wet=0.5, echo=3, sidechain=0.25); K = S.kit
    # escala in (miyako-bushi) em lá: lá sib ré mi fá
    koto = [[(0, 0, 0), (2, 5, 0), (4, 7, 0), (6, 8, 0), (8, 7, 0), (10, 5, 0), (12, 1, 0), (14, 0, 0)], [(0, -4, 0), (3, 0, 0), (6, 1, 0), (8, 5, 0), (11, 1, 0), (14, 0, 0)],
            [(0, 5, 0), (2, 7, 0), (4, 8, 0), (6, 12, 0), (8, 13, 0), (10, 12, 0), (12, 8, 0), (14, 7, 0)], [(0, 8, 0), (3, 7, 0), (6, 5, 0), (8, 7, 0), (12, 1, 0), (13, 0, 0), (14, -4, 0)]]
    flute = [[(0, 12, 8), (8, 13, 2), (10, 12, 6)], [(0, 8, 6), (6, 7, 2), (8, 5, 8)], [(0, 7, 4), (4, 8, 4), (8, 12, 8)], [(0, 13, 3), (3, 12, 3), (6, 8, 2), (8, 7, 8)],
             [(0, 17, 8), (8, 19, 2), (10, 17, 6)], [(0, 13, 4), (4, 12, 4), (8, 8, 8)], [(0, 7, 4), (4, 8, 2), (6, 7, 2), (8, 5, 4), (12, 1, 4)], [(0, 0, 14)]]
    roots = [-36, -40, -31, -35]                                                                               # lá fá ré sib
    pads = [(-12, -5, 0), (-16, -12, -7), (-19, -12, -7), (-23, -16, -11)]
    for b in range(52):
        s, k = sec(b, 0, 8, 16, 28, 36, 52)
        r = roots[b % 4]
        beat = s in (1, 2, 4)
        for st, n, _ in koto[b % 4]: S.put(K('koto', n), b, st, 0.5 if beat else 0.75, rev=0.35, dly=0.2, pan=-0.25)
        if s in (2, 4) and k % 2: 
            for j, n in enumerate((13, 12, 8, 7)): S.put(K('koto', n + 12), b, 12 + j, 0.24, rev=0.4, pan=0.4)
        if s in (0, 3): S.put(K('pad', pads[b % 4], round(S.bar + 0.2, 4), 900, 0.4), b, 0, 0.6, rev=0.5)
        if s == 0 and k >= 4 or s == 3: S.hits(K('taiko'), b, 'X.......x.....x.' if k < 6 else 'X..x..x.X.x.xxxx', 0.7, rev=0.4)
        if beat:
            S.kick(K('kick', 46, 160, 0.22, 2.6), b, ['X......x..X.....', 'X.....x...X..x..'][b % 2], 0.95)
            S.hits(K('snare', 195, 0.14), b, '........X.......', 0.85, rev=0.3); S.hits(K('clap'), b, '........x.......', 0.5, rev=0.3)
            S.hits(K('hat'), b, 'x.x.x.x.x.x.xoxo' if b % 4 != 3 else 'x.x.xoxox.xoxxxx', 0.28, pan=0.2)
            S.hits(K('taiko', 74, 0.35), b, '..x..x......x.x.' if s != 1 else '....x.......x...', 0.38, rev=0.25, pan=-0.2)
            S.play('sub', b, [(0, r, 6), (7, r, 3), (10, r + (12 if b % 2 else 0), 5.5)], 0.72, (2.8,))
            if s != 1: S.put(K('pad', pads[b % 4], round(S.bar, 4), 1600, 0.05), b, 0, 0.45, rev=0.3)
        if s in (2, 3, 4): S.play('flute', b, flute[b % 8] if s != 3 else flute[b % 4], 0.62, rev=0.5, dly=0.25, pan=0.1)
        if s == 4: S.play('lead', b, up([(n[0], n[1], n[2]) for n in flute[b % 8]], -12), 0.28, (3000,), rev=0.4, pan=-0.1)
    for b in (15, 35): S.hits(K('taiko'), b, 'x...x...x.x.xxxx', 0.75, rev=0.3)
    for b in (14, 34): S.put(K('riser', round(2 * S.bar, 4)), b, 0, 0.3, rev=0.2)
    for b in (8, 16, 36, 44, 52): S.put(K('impact', 0.9), b, 0, 0.6, rev=0.4, bus='drums')
    for j, n in enumerate((-12, -5, 0, 1, 5, 7, 12)): S.put(K('koto', n, 2.0), 52, j * 0.5, 0.5, rev=0.6)
    S.drop = 16
    return S


MUSICAS = {f.__name__: f for f in (circuito, ilha, autodromo, inferno, orbita, neon, show, sakura)}
