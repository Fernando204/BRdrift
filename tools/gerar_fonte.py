"""
Fonte de títulos e números da interface ("BR Drift"), desenhada para o jogo: caixa alta, traço constante, cantos
chanfrados e 9 graus de inclinação. Cada letra é um esqueleto (linhas) engrossado; os números têm todos a mesma largura.

    python tools/gerar_fonte.py          -> src/styles/fonts.css (a fonte vai embutida em base64: funciona por file://,
                                            pelo servidor e no app, sem mais um pedido de rede)
    python tools/gerar_fonte.py --ttf d  -> também grava os .ttf na pasta d (para ver num editor)

Precisa só do fontTools (pip install fonttools).
"""
import base64
import io
import math
import sys
from pathlib import Path

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

ROOT = Path(__file__).resolve().parent.parent
CAP, SLANT, SIDE = 700, math.tan(math.radians(9)), 34


def offset(points, half, closed):
    """Contorno(s) de uma linha engrossada, com as quinas em meia-esquadria."""
    n = len(points)

    def normal(a, b):
        dx, dy = b[0] - a[0], b[1] - a[1]
        d = math.hypot(dx, dy)
        return -dy / d, dx / d

    def side(sign):
        out = []
        for i, p in enumerate(points):
            before = normal(points[i - 1], p) if closed or i else None
            after = normal(p, points[(i + 1) % n]) if closed or i < n - 1 else None
            a, b = before or after, after or before
            mx, my = a[0] + b[0], a[1] + b[1]
            k = 2 / (mx * mx + my * my)
            out.append((p[0] + sign * half * mx * k, p[1] + sign * half * my * k))
        return out

    left, right = side(1), side(-1)
    return [left, right[::-1]] if closed else [left + right[::-1]]


def area(c):
    return sum(c[i - 1][0] * c[i][1] - c[i][0] * c[i - 1][1] for i in range(len(c))) / 2


class Face:
    def __init__(self, stroke, width):
        self.w, self.W = stroke, width
        self.glyphs = {}
        self.letters()

    def add(self, chars, width, lines=(), loops=(), shapes=(), advance=None):
        contours = []
        for pts in lines:
            contours += [c if area(c) < 0 else c[::-1] for c in offset(pts, self.w / 2, False)]
        for pts in loops:
            outer, inner = sorted(offset(pts, self.w / 2, True), key=lambda c: -abs(area(c)))
            contours += [outer if area(outer) < 0 else outer[::-1], inner if area(inner) > 0 else inner[::-1]]
        for c in shapes:
            contours.append(c if area(c) < 0 else c[::-1])
        adv = advance or width + 2 * SIDE
        shift = (adv - width) / 2
        for ch in chars:
            self.glyphs[ch] = (adv, [[(x + shift, y) for x, y in c] for c in contours])

    def letters(self):
        w, W = self.w, self.W
        h, c = w / 2, 88
        T, B, M, L = CAP - h, h, CAP / 2, h
        R, m = W - h, W / 2
        k = 150                                                    # altura das pontas de C, S, 2...
        add = self.add
        octagon = lambda x0, x1, y0, y1, d=c: [(x0 + d, y0), (x1 - d, y0), (x1, y0 + d), (x1, y1 - d), (x1 - d, y1), (x0 + d, y1), (x0, y1 - d), (x0, y0 + d)]
        d2 = 66
        add('A', W, [[(L, 0), (L, T - c), (L + c, T), (R - c, T), (R, T - c), (R, 0)], [(L, 270), (R, 270)]])
        add('B', W, loops=[[(L, B), (L, M), (R - d2, M), (R, M - d2), (R, B + d2), (R - d2, B)], [(L, M), (L, T), (R - d2 - 14, T), (R - 14, T - d2), (R - 14, M + d2), (R - d2 - 14, M)]])
        cup = [(R, T - k), (R, T - c), (R - c, T), (L + c, T), (L, T - c), (L, B + c), (L + c, B), (R - c, B), (R, B + c)]
        add('C', W, [cup + [(R, B + k)]])
        add('D', W, loops=[[(L, B), (L, T), (R - c, T), (R, T - c), (R, B + c), (R - c, B)]])
        add('E', W - 40, [[(W - 40, T), (L, T), (L, B), (W - 40, B)], [(L, M), (W - 80, M)]])
        add('F', W - 50, [[(W - 50, T), (L, T), (L, 0)], [(L, M - 10), (W - 90, M - 10)]])
        add('G', W, [cup + [(R, M), (m - 10, M)]])
        add('H', W, [[(L, 0), (L, CAP)], [(R, 0), (R, CAP)], [(L, M), (R, M)]])
        add('I', w, [[(h, 0), (h, CAP)]])
        add('J', W - 40, [[(R - 40, CAP), (R - 40, B + c), (R - 40 - c, B), (L + c, B), (L, B + c), (L, B + k)]])
        add('K', W, [[(L, 0), (L, CAP)], [(R, CAP), (R, M + 140), (R - 140, M), (R, M - 140), (R, 0)], [(L, M), (R - 140 + h * .4, M)]])
        add('L', W - 60, [[(L, CAP), (L, B), (W - 60, B)]])
        MW = W + 170
        add('M', MW, [[(L, 0), (L, T - c), (L + c, T), (MW - h - c, T), (MW - h, T - c), (MW - h, 0)], [(MW / 2, T), (MW / 2, 190)]])
        add('W', MW, [[(L, CAP), (L, B + c), (L + c, B), (MW - h - c, B), (MW - h, B + c), (MW - h, CAP)], [(MW / 2, B), (MW / 2, CAP - 190)]])
        s = w * 1.12
        add('N', W + 10, [[(L, 0), (L, CAP)], [(R + 10, 0), (R + 10, CAP)]], shapes=[[(0, CAP), (s, CAP), (W + 10, 0), (W + 10 - s, 0)]])
        add('O', W, loops=[octagon(L, R, B, T)])
        add('Q', W, loops=[octagon(L, R, B, T)], shapes=[[(m, 190), (m + w * .95, 190), (W + 20, -70), (W + 20 - w * .95, -70)]])
        P = 290
        bowl = [(L, P), (L, T), (R - c, T), (R, T - c), (R, P + c), (R - c, P)]
        add('P', W, [[(L, 0), (L, CAP)]], [bowl])
        add('R', W, [[(L, 0), (L, CAP)], [(R - c - 40, P), (R - c, P), (R, P - c), (R, 0)]], [bowl])
        snake = [(R, T - k), (R, T - c), (R - c, T), (L + c, T), (L, T - c), (L, M + d2), (L + d2, M), (R - d2, M), (R, M - d2), (R, B + c), (R - c, B), (L + c, B), (L, B + c), (L, B + k)]
        add('S', W, [snake])
        add('T', W, [[(0, T), (W, T)], [(m, 0), (m, CAP)]])
        add('U', W, [[(L, CAP), (L, B + c), (L + c, B), (R - c, B), (R, B + c), (R, CAP)]])
        add('V', W + 20, shapes=[[(0, CAP), (w * 1.05, CAP), (m + 10, 190), (W + 20 - w * 1.05, CAP), (W + 20, CAP), (m + 10 + w * .62, 0), (m + 10 - w * .62, 0)]])
        X = W + 20
        add('X', X, shapes=[[(0, CAP), (w * 1.2, CAP), (X, 0), (X - w * 1.2, 0)], [(X - w * 1.2, CAP), (X, CAP), (w * 1.2, 0), (0, 0)]])
        add('Y', W, [[(L, CAP), (L, 280 + c), (L + c, 280), (R - c, 280), (R, 280 + c), (R, CAP)], [(m, 280), (m, 0)]])
        add('Z', W, [[(0, T), (W, T)], [(0, B), (W, B)]], shapes=[[(0, w * .9), (W - w * 1.3, CAP - w), (W, CAP - w * .9), (w * 1.3, w)]])
        # números: mesma largura de avanço
        A = W + 2 * SIDE
        num = lambda ch, *a, width=W, **kw: add(ch, width, *a, advance=A, **kw)
        num('0', loops=[octagon(L, R, B, T)])
        num('1', [[(230 - h, 0), (230 - h, CAP)]], width=230, shapes=[[(0, 470), (0, 470 + w), (230 - w, CAP), (230 - h, CAP), (230 - h, CAP - w * 1.05), (230 - w, CAP - w * 1.15)]])
        num('2', [[(L, T - k), (L, T - c), (L + c, T), (R - c, T), (R, T - c), (R, M + d2), (R - d2, M), (L + d2, M), (L, M - d2), (L, B), (W, B)]])
        num('3', [[(0, T), (R - c, T), (R, T - c), (R, M + d2 - 6), (R - d2, M), (R, M - d2 + 6), (R, B + c), (R - c, B), (0, B)], [(110, M), (R - d2 + h * .4, M)]])
        num('4', [[(L, CAP), (L, 200), (W, 200)], [(R - 50, 0), (R - 50, 430)]])
        num('5', [[(W - 20, T), (L, T), (L, M + 34), (R - c, M + 34), (R, M + 34 - c), (R, B + c), (R - c, B), (L + c, B), (L, B + c), (L, B + 130)]])
        six = [(R, T - 130), (R, T - c), (R - c, T), (L + c, T), (L, T - c), (L, B + c), (L + c, B), (R - c, B), (R, B + c), (R, M + 20 - c), (R - c, M + 20), (L, M + 20)]
        num('6', [six])
        num('7', [[(0, T), (R, T), (R, M + 110), (m - 20, M - 90), (m - 20, 0)]])
        num('8', loops=[octagon(L, R, B, M, d2), octagon(L + 12, R - 12, M, T, d2)])
        num('9', [[(W - x, CAP - y) for x, y in six]])
        # sinais
        box = lambda x, y, a, b: [(x, y), (x, y + b), (x + a, y + b), (x + a, y)]
        q = w * 1.02
        add('.…'[0], q, shapes=[box(0, 0, q, q)])
        add('…', q * 5, shapes=[box(i * q * 2, 0, q, q) for i in range(3)])
        comma = lambda x, y: [(x, y + q), (x + q, y + q), (x + q, y + q * .35), (x + q * .45, y - q * .62), (x, y - q * .62), (x + q * .3, y)]
        add(',', q, shapes=[comma(0, 0)])
        add(':', q, shapes=[box(0, 90, q, q), box(0, 430, q, q)])
        add(';', q, shapes=[comma(0, 90), box(0, 430, q, q)])
        add('·•', q, shapes=[box(0, 300, q, q)])
        add('!', q, shapes=[box(0, 0, q, q), box(0, 230, q, CAP - 230)])
        add("'’‘", q * .8, shapes=[box(0, 460, q * .8, 240)])
        add('"“”', q * 2.2, shapes=[box(0, 460, q * .8, 240), box(q * 1.4, 460, q * .8, 240)])
        add('-‑−', 240, shapes=[box(0, M - h, 240, w)])
        add('–', 330, shapes=[box(0, M - h, 330, w)])
        add('—', 560, shapes=[box(0, M - h, 560, w)])
        add('_', 440, shapes=[box(0, -w, 440, w)])
        add('+', 370, shapes=[box(0, M - h, 370, w), box(185 - h, M - 185, w, 370)])
        add('=', 370, shapes=[box(0, 200, 370, w * .9), box(0, 420, 370, w * .9)])
        add('±', 370, shapes=[box(0, 380 - h, 370, w), box(185 - h, 210, w, 340), box(0, 20, 370, w)])
        z = w * .72
        add('×', 340, shapes=[[(0, 180 + z), (z, 180), (340, 520 - z), (340 - z, 520)], [(0, 520 - z), (z, 520), (340, 180 + z), (340 - z, 180)]])
        add('/', 330, shapes=[[(0, -30), (w, -30), (330, 730), (330 - w, 730)]])
        add('|', w * .8, shapes=[box(0, -60, w * .8, 820)])
        add('(', 200, [[(200, CAP + h - 20), (h + 90, CAP + h - 20), (h, CAP - 90), (h, 90), (h + 90, 20 - h), (200, 20 - h)]])
        add(')', 200, [[(0, CAP + h - 20), (110 - h, CAP + h - 20), (200 - h, CAP - 90), (200 - h, 90), (110 - h, 20 - h), (0, 20 - h)]])
        add('[', 200, [[(200, T), (h, T), (h, B), (200, B)]])
        add(']', 200, [[(0, T), (200 - h, T), (200 - h, B), (0, B)]])
        add('?', W - 40, [[(L, T - k), (L, T - c), (L + c, T), (R - 40 - c, T), (R - 40, T - c), (R - 40, M + 60), (m - 20, M - 70), (m - 20, 200)]], shapes=[box(m - 20 - q / 2, 0, q, q)])
        old, self.w = self.w, w * .72
        e = self.w / 2
        add('%', 640, loops=[octagon(e, 250, 380, CAP - e, 46), octagon(390, 640 - e, e, 320, 46)], shapes=[[(110, 0), (110 + w * .8, 0), (530, CAP), (530 - w * .8, CAP)]])
        add('°', 230, loops=[octagon(e, 230 - e, 480, CAP - e, 40)])
        add('º', 260, loops=[octagon(e, 260 - e, 420, CAP - e, 44)], shapes=[box(0, 270, 260, w * .62)])
        add('ª', 260, [[(e, 640), (e + 30, CAP - e), (260 - e - 30, CAP - e), (260 - e, CAP - e - 30), (260 - e, 400)]], [[(e, 430), (e, 540), (260 - e, 540), (260 - e, 430)]], [box(0, 270, 260, w * .62)])
        add('#', 560, shapes=[box(110, 0, w * .75, CAP), box(350, 0, w * .75, CAP), box(0, 190, 560, w * .72), box(0, 430, 560, w * .72)])
        add('$', W, [snake], shapes=[box(m - e, -80, self.w, 860)])
        self.w = old
        add('&', W + 40, [[(W + 40, B), (L + c, B), (L, B + c), (L, 260), (L + 84, 344), (R - 90, 344)], [(m + 40, 344), (L + 60, 344 + 60), (L + 40, 420), (L + 40, T - d2), (L + 40 + d2, T), (R - 60 - d2, T), (R - 60, T - d2 - 40)], [(R - 40, 440), (R - 40, 0)]])
        chevron = lambda x, dx: [(x, CAP - 90), (x + dx * w * 1.15, CAP - 90), (x + dx * (w * 1.15 + 170), M), (x + dx * w * 1.15, 90), (x, 90), (x + dx * 170, M)]
        cw = w * 1.15 + 170
        add('›>', cw, shapes=[chevron(0, 1)])
        add('‹<', cw, shapes=[chevron(cw, -1)])
        add('»', cw * 1.75, shapes=[chevron(0, 1), chevron(cw * .75, 1)])
        add('→', 560, shapes=[box(0, M - h, 400, w), [(300, 570), (300 + w * 1.1, 570), (560, M), (300 + w * 1.1, 130), (300, 130), (440, M)]])
        add('*', 300, shapes=[box(150 - w * .36, 400, w * .72, 300), [(0, 470), (40, 420), (300, 630), (260, 680)], [(0, 630), (40, 680), (300, 470), (260, 420)]])
        self.glyphs[' '] = (240, [])
        self.glyphs['\u00a0'] = (240, [])
        self.accents()

    def accents(self):
        """Acentos do português (e do espanhol) por cima ou por baixo das letras."""
        t = self.w * .86
        y = CAP + 66
        marks = {
            'acute': [[(-40, y), (50, y + 150), (50 + t, y + 150), (-40 + t * .9, y)]],
            'grave': [[(40, y), (-50, y + 150), (-50 - t, y + 150), (40 - t * .9, y)]],
            'circ': [[(-165, y), (-60, y + 140), (60, y + 140), (165, y), (165 - t, y), (0, y + 82), (-165 + t, y)]],
            'tilde': [[(-170, y + 10), (-170, y + 70), (-110, y + 134), (-30, y + 134), (60, y + 84), (100, y + 84), (100, y + 134), (170, y + 134), (170, y + 60), (120, y + 4), (30, y + 4), (-50, y + 54), (-90, y + 54), (-90, y + 10)]],
            'uml': [[(-140, y), (-140, y + t), (-140 + t, y + t), (-140 + t, y)], [(140 - t, y), (140 - t, y + t), (140, y + t), (140, y)]],
            'ced': [[(-t * .5, 20), (t * .5, 20), (t * .5, -60), (t * 1.05, -60 - t * .4), (t * 1.05, -190), (-t * 1.1, -190), (-t * 1.1, -190 + t * .66), (t * .1, -190 + t * .66), (t * .1, -70), (-t * .5, -70)]],
        }
        table = {'Á': 'Aacute', 'À': 'Agrave', 'Â': 'Acirc', 'Ã': 'Atilde', 'Ä': 'Auml', 'É': 'Eacute', 'È': 'Egrave', 'Ê': 'Ecirc', 'Ë': 'Euml', 'Í': 'Iacute', 'Ì': 'Igrave', 'Î': 'Icirc',
                 'Ï': 'Iuml', 'Ó': 'Oacute', 'Ò': 'Ograve', 'Ô': 'Ocirc', 'Õ': 'Otilde', 'Ö': 'Ouml', 'Ú': 'Uacute', 'Ù': 'Ugrave', 'Û': 'Ucirc', 'Ü': 'Uuml', 'Ç': 'Cced', 'Ñ': 'Ntilde'}
        for ch, code in table.items():
            adv, base = self.glyphs[code[0]]
            extra = [[(x + adv / 2, yy) for x, yy in c] for c in marks[code[1:]]]
            self.glyphs[ch] = (adv, base + [c if area(c) < 0 else c[::-1] for c in extra])


def build(stroke, width, weight, ttf_dir=None):
    face = Face(stroke, width)
    names = {ch: 'uni%04X' % ord(ch) for ch in face.glyphs}
    cmap = {ord(ch): n for ch, n in names.items()}
    for ch in list(face.glyphs):
        low = ch.lower()
        if len(low) == 1 and low not in face.glyphs:
            cmap[ord(low)] = names[ch]                       # só há caixa alta: a minúscula mostra a maiúscula
    glyphs, metrics = {}, {}
    pen = TTGlyphPen(None)
    for c in [[(60, 0), (60, 700), (400, 700), (400, 0)], [(120, 60), (340, 60), (340, 640), (120, 640)]]:
        pen.moveTo(c[0]), [pen.lineTo(p) for p in c[1:]], pen.closePath()
    glyphs['.notdef'], metrics['.notdef'] = pen.glyph(), (460, 60)
    for ch, (adv, contours) in face.glyphs.items():
        pen = TTGlyphPen(None)
        xs = [0]
        for c in contours:
            pts = [(round(x + (y - CAP / 2) * SLANT), round(y)) for x, y in c]
            xs += [p[0] for p in pts]
            pen.moveTo(pts[0]), [pen.lineTo(p) for p in pts[1:]], pen.closePath()
        g = pen.glyph()
        if contours:
            g.flags[0] |= 0x40                               # contornos que se sobrepõem (OVERLAP_SIMPLE)
        glyphs[names[ch]] = g
        metrics[names[ch]] = (round(adv), min(xs[1:]) if contours else 0)
    order = ['.notdef'] + [names[c] for c in face.glyphs]
    fb = FontBuilder(1000, isTTF=True)
    fb.setupGlyphOrder(order)
    fb.setupCharacterMap(cmap)
    fb.setupGlyf(glyphs)
    fb.setupHorizontalMetrics(metrics)
    fb.setupHorizontalHeader(ascent=930, descent=-210)
    fb.setupNameTable({'familyName': 'BR Drift', 'styleName': f'W{weight}', 'uniqueFontIdentifier': f'BRDrift-{weight}', 'fullName': f'BR Drift {weight}', 'psName': f'BRDrift-{weight}', 'version': 'Version 1.0'})
    fb.setupOS2(sTypoAscender=930, sTypoDescender=-210, sTypoLineGap=0, usWinAscent=930, usWinDescent=210, usWeightClass=weight, sCapHeight=CAP, sxHeight=CAP)
    fb.setupPost(italicAngle=-9)
    if ttf_dir:
        fb.font.save(Path(ttf_dir) / f'BRDrift-{weight}.ttf')
    fb.font.flavor = 'woff'
    out = io.BytesIO()
    fb.font.save(out)
    return out.getvalue()


def main():
    ttf = sys.argv[sys.argv.index('--ttf') + 1] if '--ttf' in sys.argv else None
    css = ['/* Gerado por tools/gerar_fonte.py: não editar à mão. Fonte de títulos e números da interface. */']
    for weight, stroke, width in ((600, 96, 418), (800, 134, 446)):
        data = build(stroke, width, weight, ttf)
        css.append(f"@font-face{{font-family:'BR Drift';font-weight:{weight};font-style:normal;font-display:block;src:url(data:font/woff;base64,{base64.b64encode(data).decode()}) format('woff')}}")
        print(weight, len(data), 'bytes')
    (ROOT / 'src/styles/fonts.css').write_text('\n'.join(css) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
