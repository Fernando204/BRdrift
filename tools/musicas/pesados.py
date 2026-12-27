"""Segunda leva de remixes, bem mais pesada: phonk brasileiro (montagem, automotivo, bruxaria) com a melodia de cada pista.

Batida de funk, 808 estourado num canal só dele, voz sintética picotada, atabaque e o "tuin" agudo.
Usa as melodias e os baixos de remixes.py; o que muda por pista é a batida, o andamento, os gritos e os extras.

Duas mixagens: a pesada (808 comprido) e o batidão, em que todo grave é pancada curta: nada soa entre uma batida e outra,
o sub sai e a força fica entre 60 e 250 Hz, onde o fone e a caixa pequena também batem.
"""
import numpy as np
from remixes import R
from sintetizador import SR, Kit, Song, adsr, bp, hp, hz, lp, saw, square, tm

BATIDAS = {   # bumbo (2 compassos), palma, atabaque agudo, atabaque grave, chimbal
    'tchutcha': (('X.......X.X.....', 'X.......X.X...x.'), '...X..X.....X...', '..x..x.x...x..xx', 'x...x....x...x..', 'x.x.x.x.x.x.x.x.'),
    'montagem': (('X..X..X...X.X...', 'X..X..X.X.X..Xx.'), '....X..x....X..x', '..xx..x...xx..x.', 'x.....x.x.....x.', 'xoxoxoxoxoxoxoxo'),
    'automotivo': (('X...X...X...X...', 'X...X...X...X.XX'), '...X..X....X..X.', 'x..x..x.x..x..x.', '..x...x...x...x.', '..x...x...x...x.'),
    'bruxaria': (('X..X....X.X.....', 'X..X....X.X..X..'), '......X.....X..x', '.x.x..x..x.x..xx', 'x....x..x....x..', 'x.x.xox.x.x.xoxx'),
}
P = {   # gritos: (passo, vogal) no compasso par e no ímpar
    'circuito': dict(bpm=150, batida='montagem', gritos=(((0, 'e'), (6, 'e')), ((0, 'e'), (3, 'e'), (6, 'a'), (10, 'o'))), extra='buzina'),
    'ilha': dict(bpm=130, batida='tchutcha', gritos=(((3, 'a'), (6, 'a'), (12, 'a')), ((0, 'o'), (3, 'a'), (6, 'a'), (14, 'e'))), extra='tuin'),
    'autodromo': dict(bpm=145, batida='automotivo', gritos=(((0, 'o'), (8, 'o')), ((0, 'o'), (4, 'e'), (8, 'o'), (14, 'e'))), extra='guitar'),
    'inferno': dict(bpm=132, batida='bruxaria', gritos=(((0, 'u'), (8, 'o')), ((3, 'u'), (6, 'u'), (12, 'a'))), extra='sirene'),
    'orbita': dict(bpm=128, batida='bruxaria', gritos=(((6, 'u'),), ((6, 'u'), (12, 'e'), (14, 'e'))), extra='tuin'),
    'neon': dict(bpm=155, batida='montagem', gritos=(((0, 'a'), (3, 'a'), (6, 'e')), ((8, 'a'), (10, 'a'), (12, 'e'), (14, 'e'))), extra='sirene'),
    'show': dict(bpm=136, batida='automotivo', gritos=(((3, 'e'), (6, 'e'), (11, 'e'), (14, 'a')), ((0, 'e'), (8, 'e'), (12, 'o'))), extra='buzina'),
    'sakura': dict(bpm=134, batida='tchutcha', gritos=(((0, 'o'), (12, 'a')), ((6, 'a'), (8, 'o'), (12, 'a'))), extra='taiko'),
}
VOGAIS = {'a': (750, 1250, 2600), 'e': (480, 1900, 2600), 'o': (460, 850, 2500), 'u': (330, 700, 2300)}
corta = lambda x, k: np.clip(k * x, -1, 1) * 0.7 + np.tanh(k * x) * 0.3      # estouro seco, de caixa no limite
grave_de = lambda n: (n + 41) % 12 - 41                                       # leva a nota para a região do 808 (41 a 78 Hz)


class KitPesado(Kit):
    def bumbao(self):
        t = tm(0.42)
        s = np.sin(2 * np.pi * np.cumsum(46 + 260 * np.exp(-t / 0.018)) / SR) * np.exp(-t / 0.17)
        s = corta(s, 5) + bp(self.noise(len(t)), 1800, 7000) * np.exp(-t / 0.006) * 0.8
        return s * np.clip((t[-1] - t) / 0.05, 0, 1)

    def estouro(self, semi, length, slide=0.0):
        """808 no limite: o sub limpo por baixo e a camada rasgada (dobrada sobre si mesma) por cima."""
        t, f = tm(length), hz(semi)
        s = np.sin(2 * np.pi * np.cumsum(f * 2 ** (slide / 12 * np.clip((t / length - 0.4) / 0.5, 0, 1))) / SR)
        e = adsr(t, 0.002, length * 1.6, 0.45, 0.018)
        rasgo = np.sin(3.4 * s * e + 0.5 * s * s * e)
        return corta(s * e, 4) * 0.62 + bp(np.tanh(3 * rasgo), 90, 2600) * 0.42 * e

    def tum(self, k=1.0):
        """Bumbo do batidão: a pancada desce até 50 Hz e para ali, curta, com estalo no ataque."""
        t = tm(0.36)
        s = np.sin(2 * np.pi * np.cumsum(50 + 70 * np.exp(-t / 0.045) + 320 * np.exp(-t / 0.009)) / SR) * np.exp(-(t / (0.175 * k)) ** 1.6)
        return (corta(s, 3.2) * np.exp(-(t / (0.235 * k)) ** 3) + bp(self.noise(len(t)), 1500, 6000) * np.exp(-t / 0.005) * 1.1) * np.clip((t[-1] - t) / 0.04, 0, 1)

    def pancada(self, semi, decay=0.115):
        """Tambor afinado que faz o papel do baixo: a nota aparece, mas morre antes da próxima batida."""
        t, f = tm(decay * 3), hz(semi)
        p = 2 * np.pi * np.cumsum(f * (1 + 0.9 * np.exp(-t / 0.014))) / SR
        s = (np.sin(p) + 0.55 * np.sin(2 * p) + 0.25 * np.sin(3 * p)) * np.exp(-(t / decay) ** 1.4)
        return (corta(s, 2.2) * np.exp(-(t / (decay * 1.7)) ** 3) + bp(self.noise(len(t)), 700, 3500) * np.exp(-t / 0.006) * 0.7) * np.clip((t[-1] - t) / 0.03, 0, 1)

    def cano(self, semi, length=0.42):
        """Cowbell rasgado: a nota, a quinta e a oitava de baixo, cortadas no talo."""
        t, f = tm(length), hz(semi)
        s = bp(square(t, f) + 0.9 * square(t, f * 1.5) + 0.7 * square(t, f / 2), f * 0.45, min(f * 8, 15000))
        return lp(corta(s * (np.exp(-t / 0.035) * 0.45 + np.exp(-t / 0.17) * 0.55), 4.5), 9500) * 0.55 * np.clip((t[-1] - t) / 0.03, 0, 1)

    def grito(self, vogal, semi=-21, length=0.2):
        """Voz sintética picotada: serra que cai de altura passando pelas ressonâncias da vogal."""
        t = tm(length)
        p = hz(semi) * 2 ** ((2.5 * np.exp(-t / 0.03) - 4 * (t / length) ** 2) / 12)
        ph = np.cumsum(p) / SR
        raw = 2 * (ph % 1) - 1 + 0.6 * (2 * ((ph * 1.013) % 1) - 1) + self.noise(len(t)) * (0.12 + 0.7 * np.exp(-t / 0.012))
        s = sum(bp(raw, f * 0.88, f * 1.14) * g for f, g in zip(VOGAIS[vogal], (1.0, 0.85, 0.5)))
        return np.tanh(5 * s) * adsr(t, 0.006, length, 0.7, 0.05) * 0.6

    def atabaque(self, f=300, decay=0.07):
        t = tm(decay * 5)
        s = np.sin(2 * np.pi * np.cumsum(f * (1 + 0.5 * np.exp(-t / 0.012))) / SR) * np.exp(-t / decay)
        return np.tanh(3 * s + bp(self.noise(len(t)), 900, 4500) * np.exp(-t / 0.008) * 1.2) * np.clip((t[-1] - t) / 0.02, 0, 1)

    def palmao(self):
        return np.tanh(3.2 * (self.clap(0.12) + np.pad(self.snare(210, 0.1), (0, 0))[:len(tm(0.4))] * 0.6))

    def tuin(self, semi, length):
        """O apito agudo da bruxaria: quase um seno, chegando de cima."""
        t = tm(length)
        p = np.cumsum(hz(semi) * 2 ** (3 * np.exp(-t / 0.02) / 12)) / SR
        return np.tanh(1.6 * np.sin(2 * np.pi * p)) * adsr(t, 0.003, 0.12, 0.35, 0.03) * 0.5

    def sirene(self, length):
        t = tm(length)
        p = np.cumsum(620 * 2 ** (0.75 * np.sin(2 * np.pi * 2 / length * t - np.pi / 2))) / SR
        return lp(np.tanh(2 * np.sin(2 * np.pi * p) + 0.5 * (2 * (p % 1) - 1)), 4500) * np.minimum(1, t / 0.05) * np.clip((length - t) / 0.1, 0, 1) * 0.4

    def buzina(self, semi, length):
        t = tm(length)
        s = sum(saw(t, hz(semi + k) * d) for k in (0, 7, 12) for d in (0.994, 1.006))
        return lp(hp(np.tanh(1.8 * s), 250), 4200) * adsr(t, 0.008, 0.4, 0.8, 0.04) * 0.4


class MesaPesada(Song):
    """O 808 tem um canal só dele: abre espaço para o bumbo e estoura junto com a bateria antes do master."""

    def __init__(self, *a, **k):
        super().__init__(*a, **k)
        self.kit = KitPesado(a[3])
        self.dry['grave'] = np.zeros((2, self.n), np.float32)
        self.batidao = False

    def master(self, level=-9.5, bass=6.0):
        g = np.ones(self.n, np.float32)
        t = tm(0.16)
        duck = (1 - 0.75 * np.exp(-(t / 0.075) ** 2)).astype(np.float32)
        for k in self.kicks:
            i = int(k * SR); m = min(len(duck), self.n - i)
            g[i:i + m] = np.minimum(g[i:i + m], duck[:m])
        baixo = self.dry.pop('grave') * (1 if self.batidao else g)
        if self.batidao:                                               # sem sub, bateria na frente e quase sem achatar o ataque
            self.dry['drums'] = np.stack([hp(x, 34) for x in np.tanh(self.dry['drums'] * 0.8 + baixo * 0.62)]).astype(np.float32) * 1.75
            self.dry['music'] = np.stack([hp(x, 170) for x in np.tanh(self.dry['music'] * 1.2)]).astype(np.float32) * 0.8
            return super().master(level, bass)
        self.dry['drums'] = corta(self.dry['drums'] * 0.62 + baixo * 0.85, 1.35).astype(np.float32) * 1.5
        self.dry['music'] = np.tanh(self.dry['music'] * 1.3)
        return super().master(level, bass)


def pesado(name, batidao=False):
    c, base = P[name], R[name]
    S = MesaPesada(name, c['bpm'], 56, 300 + len(name) * 11, reverb=1.3, wet=0.32, echo=3, sidechain=0.7); K = S.kit
    S.batidao = batidao
    kicks, clap, alto, baixo, hats = BATIDAS[c['batida']]
    mel, low, extra = base['mel'], base['baixo'], c['extra']
    bumbo, palma, hat, aberto = K('tum', 0.86 if c['batida'] in ('montagem', 'automotivo') else 1.0) if batidao else K('bumbao'), K('palmao'), K('hat', 0.02), K('hat', 0.09)
    at_a, at_b = K('atabaque', 330), K('atabaque', 175, 0.1)
    vp, va = (0.8, 0.62) if batidao else (0.62, 0.37)                  # força da palma e dos atabaques

    curta = 0.092 if c['batida'] in ('montagem', 'automotivo') else 0.115   # batida cheia pede tambor mais curto

    def grave(n, dur, queda, b, st, vol):
        if not batidao: S.put(K('estouro', n, dur, queda), b, st, vol, bus='grave')
        elif dur < S.bar / 2 or st: S.put(K('pancada', (n + 36) % 12 - 36, curta), b, st, vol, bus='grave')
        else:                                                          # nota comprida vira levada de tambor
            for k in (0, 3, 6, 10, 12): S.put(K('pancada', (n + 36) % 12 - 36, curta), b, k, vol * (1 if k in (0, 6) else 0.7), bus='grave')

    def riff(b, vol, dark=None, ate=16, **kw):
        for st, n, _ in mel[b % len(mel)]:
            if st < ate:
                s = K('cano', n)
                S.put(lp(s, dark) if dark else s, b, st, vol, **kw)

    def gritos(b, vol, **kw):
        for st, v in c['gritos'][b % 2]:
            S.put(K('grito', v), b, st, vol, pan=0.25 if st % 4 else -0.25, **kw)

    def marca(b, vol):                                                 # o som que só esta pista tem
        r = low[b % len(low)] + 24
        if extra == 'tuin':
            for st, n, ln in mel[b % len(mel)]: S.put(K('tuin', n + 12, round(min(ln, 3) * S.step, 4)), b, st, vol * 0.42, pan=0.3, dly=0.3)
        elif extra == 'sirene':
            if b % 2 == 0: S.put(K('sirene', round(2 * S.bar, 4)), b, 0, vol * 0.42, pan=-0.3, rev=0.3)
        elif extra == 'buzina':
            for st in ((0, 3, 6) if b % 4 == 0 else (12, 14) if b % 4 == 3 else ()): S.put(K('buzina', r, round(2 * S.step, 4)), b, st, vol * 0.7, rev=0.25, dly=0.2)
        elif extra == 'guitar':
            for lado in (-0.7, 0.7):
                for st in (0, 3, 6, 10): S.put(K('guitar', r - 12, round((3 if st < 6 else 4) * S.step, 4), False, (0, 7, 12)), b, st, vol * 0.42, pan=lado)
        else:
            S.hits(K('taiko'), b, 'X.....x.x..x..x.', vol * 0.7, rev=0.2)

    def drop(b, k, forte):
        """k: compasso dentro do drop. `forte`: segunda metade, com o 808 cantando a melodia."""
        ultimo = k % 8 == 7
        ate = 12 if ultimo else 16                                     # a frase termina num silêncio seco
        desenho = kicks[k % 2][:ate].ljust(16, '.')
        S.kick(bumbo, b, desenho, 1.1)
        S.hits(palma, b, clap[:ate].ljust(16, '.'), vp, rev=0.08)
        S.hits(at_a, b, alto[:ate].ljust(16, '.'), va - 0.03, pan=0.35); S.hits(at_b, b, baixo[:ate].ljust(16, '.'), va + 0.03, pan=-0.35)
        S.hits(hat, b, hats[:ate].ljust(16, '.'), 0.3, pan=0.15)
        if k >= 8 or forte: S.hits(aberto, b, '..x...x...x.' if ultimo else '..x...x...x...x.', 0.2, pan=-0.25)
        r = low[b % len(low)]
        if forte:                                                      # 808 cantando a melodia
            notas = [(st, grave_de(n)) for st, n, _ in mel[b % len(mel)] if st < ate]
            if notas[0][0]: notas.insert(0, (0, r))
        elif c['batida'] == 'automotivo':                              # grave no contratempo
            notas = [(st, r + (12 if st == 14 and k % 2 else 0)) for st in (0, 2, 6, 10, 14) if st < ate]
        else:
            notas = [(i, r) for i, x in enumerate(desenho) if x == 'X']
        for (st, n), fim in zip(notas, [q[0] for q in notas[1:]] + [ate]):
            queda = (-12 if ultimo else 12 if k % 4 == 1 else 0) if fim == ate else 0
            grave(n, round((fim - st) * S.step, 4), queda, b, st, 0.95)
        riff(b, 0.8, ate=ate, rev=0.08, pan=-0.05)
        if k % 4 == 3 and not ultimo:                                  # montagem: a última nota gaguejando
            n = mel[b % len(mel)][-1][1]
            for j in range(8): S.put(K('cano', n + (12 if j >= 4 else 0), 0.1), b, 12 + j * 0.5, 0.35 + 0.05 * j, pan=0.4 if j % 2 else -0.4)
        gritos(b, 0.6 if forte or k >= 4 else 0.45, dly=0.12)
        if k >= 8 or forte: marca(b, 0.8 if forte else 0.6)
        if ultimo: S.put(K('grito', 'e', -14, 0.3), b, 12, 0.75, dly=0.4)

    for b in range(56):
        r = low[b % len(low)]
        if b < 4:
            riff(b, 0.6, 500 + 500 * b, rev=0.3, dly=0.2)
            grave(r, round(S.bar * 0.95, 4), 0, b, 0, 0.45)
            if b % 2: gritos(b, 0.4, rev=0.4, dly=0.3)
        elif b < 8 or 28 <= b < 32:                                    # subida: a batida acelera e corta antes do drop
            f = b % 4
            riff(b, 0.7, None if f > 1 else 2500, ate=12 if f == 3 else 16, rev=0.15)
            S.hits(palma, b, ('x...x...x...x...', 'x...x...x...x...', 'x.x.x.x.x.x.x.x.', 'xxxxxxxxxxxx....')[f], 0.3 + 0.08 * f, rev=0.15)
            if f < 3: gritos(b, 0.45, dly=0.2); S.kick(bumbo, b, 'X...X...X...X...', 0.6 + 0.1 * f)
            else: S.put(K('riser', round(S.bar * 0.75, 4)), b, 0, 0.6); S.put(K('grito', 'e', -16, 0.35), b, 12, 0.95, dly=0.2)
        elif b < 24: drop(b, b - 8, False)
        elif b < 28:                                                   # respiro escuro: sino abafado, grave comprido e palma longe
            riff(b, 0.55, 1200, rev=0.4, dly=0.3); marca(b, 0.6)
            grave(r, round(S.bar * 0.95, 4), -5 if b == 27 else 0, b, 0, 0.7)
            S.hits(palma, b, '........X.......', 0.5, rev=0.5); S.hits(at_a, b, alto, 0.2, rev=0.3)
        elif b < 52: drop(b, b - 32 if b < 48 else b - 44, b < 52)
        else:
            riff(b, 0.55 * (56 - b) / 4, 2200 - 450 * (b - 52), rev=0.5, dly=0.35)
            if b == 52: grave(r, 2.4, -12, b, 0, 1.0)
    for b in (8, 16, 32, 40, 48): S.put(K('impact', 0.15 if batidao else 0.8), b, 0, 0.9, rev=0.15, bus='drums'); S.put(K('crash'), b, 0, 0.3, bus='drums')
    S.drop, S.nivel, S.peso = (8, -7.5, 6.5) if batidao else (8, -6.2, 8.5)
    return S


PESADOS = {n: (lambda n=n: pesado(n)) for n in P}
BATIDOES = {n: (lambda n=n: pesado(n, True)) for n in P}
