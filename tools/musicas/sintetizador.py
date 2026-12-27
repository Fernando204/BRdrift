"""Sintetizador das músicas das pistas (só NumPy/SciPy): instrumentos, mesa (canais, eco, reverb, sidechain) e master.

As músicas ficam em musicas.py; gerar.py toca todas em paralelo e grava os arquivos do jogo.
Alturas em semitons a partir do lá 440 Hz (0 = lá4, -12 = lá3...). Tempos em compassos e passos de 1/16.
"""
import numpy as np
from scipy.signal import butter, fftconvolve, lfilter, sosfilt

SR = 44100
hz = lambda semi: 440.0 * 2 ** (semi / 12)


def _f(kind, x, f, order=2):
    f = np.clip(f, 20, SR * 0.45)
    return sosfilt(butter(order, f, btype=kind, fs=SR, output='sos'), x)


lp = lambda x, f, o=2: _f('low', x, f, o)
hp = lambda x, f, o=2: _f('high', x, f, o)
bp = lambda x, a, b, o=2: _f('band', x, [a, b], o)


def tm(length):
    return np.arange(int(length * SR)) / SR


def adsr(t, a, d, s, r):
    """Envelope com sustentação; o corte (r segundos) fica no fim da nota."""
    e = np.where(t < a, t / max(a, 1e-4), s + (1 - s) * np.exp(-(t - a) / max(d, 1e-4)))
    return e * np.clip((t[-1] - t) / max(r, 1e-4), 0, 1)


def saw(t, f, ph=0.0):
    """Dente de serra com correção polyBLEP (sem o chiado metálico da serra ingênua)."""
    dt = f / SR
    p = (t * f + ph) % 1.0
    y = 2 * p - 1
    a, b = p < dt, p > 1 - dt
    q = p[a] / dt
    y[a] -= q + q - q * q - 1
    q = (p[b] - 1) / dt
    y[b] -= q * q + q + q + 1
    return y


def square(t, f, w=0.5, ph=0.0):
    return (saw(t, f, ph) - saw(t, f, ph + w)) * 0.7


def balance(x, strength=0.8, bass=0.0):
    """Aproxima o equilíbrio de graves, médios e agudos ao de uma música pronta (a melodia aparece em caixa pequena)."""
    X, f = np.fft.rfft(x), np.fft.rfftfreq(x.shape[1], 1 / SR)
    P = (np.abs(X) ** 2).sum(0)
    bands, target = ((20, 120), (120, 500), (500, 2000), (2000, 6000), (6000, 16000)), np.array([-4.0 + bass, -5.0, -7.0, -12.0, -17.0])
    level = np.array([10 * np.log10(P[(f >= a) & (f < b)].sum() / P.sum() + 1e-9) for a, b in bands])
    gain = np.clip((target - level) * strength, -6, 7)
    curve = np.interp(np.log(np.maximum(f, 10)), np.log([np.sqrt(a * b) for a, b in bands]), gain)
    return np.fft.irfft(X * 10 ** (curve / 20), x.shape[1])


class Kit:
    """Instrumentos. Cada chamada repetida devolve o som já calculado."""

    def __init__(self, seed):
        self.rng = np.random.default_rng(seed)
        self.memo = {}

    def __call__(self, name, *a):
        key = (name, a)
        if key not in self.memo:
            self.memo[key] = getattr(self, name)(*a)
        return self.memo[key]

    def noise(self, n):
        return self.rng.standard_normal(n)

    # ---------------------------------------------------------------- bateria
    def kick(self, base=48, punch=160, decay=0.2, drive=2.0):
        t = tm(decay * 2.6)
        s = np.sin(2 * np.pi * np.cumsum(base + punch * np.exp(-t / 0.022)) / SR) * np.exp(-t / decay)
        s += hp(self.noise(len(t)), 2500) * np.exp(-t / 0.003) * 0.35
        return np.tanh(drive * s) / np.tanh(drive) * np.clip((t[-1] - t) / 0.03, 0, 1)

    def snare(self, tone=190, decay=0.13, bright=8000):
        t = tm(0.45)
        body = np.sin(2 * np.pi * np.cumsum(tone + 90 * np.exp(-t / 0.012)) / SR) * np.exp(-t / 0.07)
        wire = bp(self.noise(len(t)), 700, bright) * np.exp(-t / decay)
        return np.tanh(1.5 * (body * 0.8 + wire * 0.75))

    def clap(self, decay=0.1):
        t = tm(0.4)
        e = sum(np.where(t >= o, np.exp(-np.maximum(t - o, 0) / (0.007 if o < 0.03 else decay)), 0) for o in (0, 0.012, 0.022, 0.033))
        return bp(self.noise(len(t)), 850, 6500) * e * 0.6

    def hat(self, decay=0.025):
        t = tm(max(0.05, decay * 5))
        ring = sum(square(t, f) for f in (3170, 4270, 5230, 6790)) * 0.12
        return hp(self.noise(len(t)) * 0.6 + ring, 7500, 4) * np.exp(-t / decay)

    def crash(self, decay=0.9):
        t = tm(decay * 3.5)
        return hp(self.noise(len(t)), 3500) * np.exp(-t / decay) * np.minimum(1, t / 0.002) * 0.5

    def tom(self, f=110, decay=0.22):
        t = tm(decay * 4)
        s = np.sin(2 * np.pi * np.cumsum(f * (1 + 0.6 * np.exp(-t / 0.03))) / SR) * np.exp(-t / decay)
        return np.tanh(1.8 * s + lp(self.noise(len(t)), 1800) * np.exp(-t / 0.012) * 0.6)

    def taiko(self, f=62, decay=0.55):
        t = tm(decay * 3.2)
        s = np.sin(2 * np.pi * np.cumsum(f * (1 + 0.45 * np.exp(-t / 0.045))) / SR) * np.exp(-t / decay)
        s += np.sin(2 * np.pi * f * 1.59 * t) * np.exp(-t / (decay * 0.4)) * 0.4
        return np.tanh(1.7 * (s + lp(self.noise(len(t)), 900) * np.exp(-t / 0.02) * 0.9))

    def anvil(self):
        t = tm(0.7)
        s = sum(np.sin(2 * np.pi * f * t + i) * np.exp(-t / d) for i, (f, d) in enumerate([(412, .2), (1130, .16), (1870, .12), (2960, .08), (4410, .05)]))
        return np.tanh(s * 0.6 + hp(self.noise(len(t)), 3000) * np.exp(-t / 0.008))

    def cowbell(self, semi=0, decay=0.16):
        t, r = tm(0.42), 2 ** (semi / 12)
        s = square(t, 540 * r) + square(t, 800 * r)
        return bp(s, 420 * r, min(3000 * r, 15000)) * (np.exp(-t / 0.03) * 0.5 + np.exp(-t / decay) * 0.5) * 0.7

    def sino(self, semi, decay=0.15):
        """Cowbell afinado (phonk): a nota e a quinta dela, com bastante saturação."""
        t, f = tm(0.4), hz(semi)
        s = bp(square(t, f) + 0.9 * square(t, f * 1.5), f * 0.8, min(f * 7, 15000))
        return np.tanh(2.6 * s * (np.exp(-t / 0.03) * 0.5 + np.exp(-t / decay) * 0.5)) * 0.62 * np.clip((t[-1] - t) / 0.03, 0, 1)

    # ---------------------------------------------------------------- graves
    def grave(self, semi, length, slide=0.0):
        """808 estourado: a saturação cria os harmônicos que fazem o grave aparecer até em caixa pequena."""
        t, f = tm(length), hz(semi)
        s = np.sin(2 * np.pi * np.cumsum(f * 2 ** (slide / 12 * np.clip((t / length - 0.55) / 0.3, 0, 1))) / SR)
        e = adsr(t, 0.003, length * 1.2, 0.35, 0.02)
        return np.tanh(6 * s * e + 0.8 * np.sign(s) * e * np.exp(-t / 0.05)) * 0.62 * (0.35 + 0.65 * e) + s * e * 0.35

    def sub(self, semi, length, drive=2.4, slide=0.0):
        t, f = tm(length), hz(semi)
        s = np.sin(2 * np.pi * np.cumsum(f * 2 ** (slide / 12 * np.exp(-t / 0.05))) / SR)
        return np.tanh(drive * s * adsr(t, 0.004, length * 0.8, 0.25, 0.02)) * 0.9

    def synthbass(self, semi, length, cut=900, res=1.0):
        t, f = tm(length), hz(semi)
        raw = saw(t, f) * 0.6 + square(t, f * 1.004) * 0.4
        env = np.exp(-t / 0.09)
        s = lp(raw, cut) * (1 - env) + lp(raw, min(cut * 4.5, 12000)) * env * res + np.sin(2 * np.pi * f * t) * 0.5
        return np.tanh(1.6 * s * adsr(t, 0.003, 0.2, 0.7, 0.015))

    def reese(self, semi, length, cut=700):
        t, f = tm(length), hz(semi)
        raw = sum(saw(t, f * d, i * 0.31) for i, d in enumerate((0.988, 1.0, 1.013))) / 2
        wob = 0.5 + 0.5 * np.sin(2 * np.pi * 2.9 * t)
        s = lp(raw, cut) * (1 - wob) + lp(raw, cut * 3) * wob
        return np.tanh(2.2 * s * adsr(t, 0.006, length, 0.9, 0.03)) * 0.7 + np.sin(2 * np.pi * f * t) * adsr(t, 0.006, length, 0.9, 0.03) * 0.5

    # ---------------------------------------------------------------- cordas
    def string(self, semi, length, bright=0.55, damp=0.996):
        """Corda dedilhada (Karplus-Strong)."""
        f = hz(semi)
        N = max(2, int(SR / f))
        loop = N + 0.5 - 0.12 * bright                       # atraso real da corda (o filtro soma uma fração de amostra)
        ratio = f * loop / SR                                # e a correção fina da altura, lendo a corda mais devagar ou depressa
        n = int(length * SR)
        m = int(n * ratio) + 4
        x = np.zeros(max(m, N))
        x[:N] = lp(self.noise(N), 1200 + 12000 * bright, 1)
        a = np.zeros(N + 2)
        a[0], a[N], a[N + 1] = 1, -damp * (0.5 + 0.12 * bright), -damp * (0.5 - 0.12 * bright)
        y = np.interp(np.arange(n) * ratio, np.arange(len(x)), lfilter([1.0], a, x))
        return y / (np.max(np.abs(y)) + 1e-9) * np.clip((n - np.arange(n)) / SR / 0.03, 0, 1)

    def guitar(self, semi, length, mute=False, notes=(0, 7, 12), gain=9.0):
        """Guitarra distorcida: a corda, a saturação e a caixa (corte de graves e agudos)."""
        t = tm(length)
        s = sum(self.string(semi + k, length, 0.5, 0.985 if mute else 0.9992) for k in notes)
        if mute:
            s = s * np.exp(-t[:len(s)] / 0.09)
        s = np.tanh(gain * hp(s, 110)) + 0.35 * np.tanh(gain * 3 * bp(s, 400, 2500))
        return lp(hp(s, 85), 4300, 4) * 0.6

    def solo(self, semi, length, bend=0.0):
        """Guitarra solo: serra saturada com vibrato entrando depois do ataque."""
        t, f = tm(length), hz(semi)
        vib = 0.22 * np.sin(2 * np.pi * 5.6 * t) * np.clip((t - 0.16) / 0.25, 0, 1) + bend * np.exp(-t / 0.05)
        p = np.cumsum(f * 2 ** (vib / 12)) / SR
        s = 2 * (p % 1) - 1 + 0.5 * (2 * ((p * 1.002) % 1) - 1)
        s = np.tanh(3 * lp(s, 3200))
        return lp(hp(s, 250), 5200, 3) * adsr(t, 0.008, 0.5, 0.75, 0.04) * 0.5

    def koto(self, semi, length=1.1):
        t = tm(length)
        s = self.string(semi, length, 0.95, 0.9965)
        return hp(s, 180) + bp(self.noise(len(s)), 1800, 5000) * np.exp(-t[:len(s)] / 0.004) * 0.25

    # ---------------------------------------------------------------- melodia
    def lead(self, semi, length, cut=5200, voices=7, spread=0.16):
        t, f = tm(length), hz(semi)
        s = sum(saw(t, f * 2 ** (spread * (i / (voices - 1) * 2 - 1) / 12), i * 0.377) for i in range(voices)) / voices ** 0.6
        return lp(s, cut) * adsr(t, 0.006, 0.35, 0.7, 0.04) * 0.5

    def brass(self, semi, length):
        t, f = tm(length), hz(semi)
        s = saw(t, f) + saw(t, f * 1.006, 0.4) + 0.5 * square(t, f * 0.997)
        k = np.clip(t / 0.05, 0, 1) * (0.55 + 0.45 * np.exp(-t / 0.18))
        return (lp(s, 1200) * (1 - k) + lp(s, 6500) * k) * adsr(t, 0.012, 0.3, 0.75, 0.04) * 0.36

    def chip(self, semi, length, w=0.25):
        t = tm(length)
        return lp(square(t, hz(semi), w), 7000) * adsr(t, 0.002, 0.12, 0.45, 0.02) * 0.55

    def pluck(self, semi, length=0.35, cut=3800):
        t, f = tm(length), hz(semi)
        s, e = saw(t, f) + saw(t, f * 1.008, 0.3), np.exp(-t / 0.06)
        return (lp(s, cut) * e + lp(s, cut * 0.25) * (1 - e)) * np.exp(-t / (length * 0.35)) * np.clip((t[-1] - t) / 0.02, 0, 1) * 0.5

    def bell(self, semi, length=1.6):
        t, f = tm(length), hz(semi)
        s = np.sin(2 * np.pi * f * t + 2.2 * np.exp(-t / 0.35) * np.sin(2 * np.pi * f * 3.5 * t))
        return (s + 0.35 * np.sin(2 * np.pi * f * 2 * t) * np.exp(-t / 0.2)) * np.exp(-t / (length * 0.3)) * np.clip((t[-1] - t) / 0.05, 0, 1) * 0.5

    def flute(self, semi, length, bend=-1.2):
        """Flauta de bambu: sopro, vibrato lento e a nota chegando por baixo."""
        t, f = tm(length), hz(semi)
        vib = 0.32 * np.sin(2 * np.pi * 5.0 * t) * np.clip((t - 0.22) / 0.4, 0, 1) + bend * np.exp(-t / 0.045)
        p = 2 * np.pi * np.cumsum(f * 2 ** (vib / 12)) / SR
        s = np.sin(p) + 0.32 * np.sin(2 * p) + 0.12 * np.sin(3 * p)
        air = bp(self.noise(len(t)), f * 0.9, min(f * 3.2, 14000)) * (0.10 + 0.4 * np.exp(-t / 0.05))
        return (s * 0.5 + air) * adsr(t, 0.045, 0.6, 0.8, 0.09)

    def pad(self, chord, length, cut=1500, attack=0.5):
        t = tm(length)
        s = sum(saw(t, hz(k) * 2 ** (d / 12), i * 0.17 + j * 0.41) for i, k in enumerate(chord) for j, d in enumerate((-0.11, 0.0, 0.12))) / len(chord) ** 0.7
        return lp(s, cut) * np.minimum(1, t / attack) * np.clip((length - t) / 0.35, 0, 1) * 0.35

    def choir(self, chord, length):
        """Coro sintético: as serras passam pelas ressonâncias da vogal "a/o"."""
        raw = self.pad(chord, length, 6000, 0.12)
        return sum(bp(raw, f * 0.86, f * 1.16) * g for f, g in ((520, 1.0), (920, 0.8), (2500, 0.35))) * 2.4

    def stab(self, chord, length=0.3, cut=5000):
        t = tm(length)
        s = sum(saw(t, hz(k) * d, i * 0.23) for i, k in enumerate(chord) for d in (0.996, 1.0, 1.005)) / len(chord)
        return lp(s, cut) * adsr(t, 0.003, 0.1, 0.5, 0.03) * 0.5

    # ---------------------------------------------------------------- efeitos
    def riser(self, length):
        t = tm(length)
        k, x = t / length, self.noise(len(t))
        bands = [bp(x, f, f * 2.2) for f in (400, 1000, 2400, 5500)]
        pos = k * 3
        s = sum(b * np.clip(1 - np.abs(pos - i), 0, 1) for i, b in enumerate(bands))
        s += np.sin(2 * np.pi * np.cumsum(180 * 2 ** (k * 3.2)) / SR) * 0.22
        return s * k ** 1.6

    def impact(self, decay=0.8):
        t = tm(decay * 3.2)
        boom = np.sin(2 * np.pi * np.cumsum(34 + 70 * np.exp(-t / 0.07)) / SR) * np.exp(-t / decay)
        return np.tanh(1.7 * boom) + hp(self.noise(len(t)), 3000) * np.exp(-t / decay) * 0.25

    def cheer(self, length):
        """Torcida: muito ruído nas faixas da voz, com ondulação."""
        t = tm(length)
        s = sum(bp(self.noise(len(t)), f, f * 1.5) * (0.7 + 0.3 * np.sin(2 * np.pi * r * t + i)) for i, (f, r) in enumerate([(450, .7), (800, 1.1), (1300, 1.7), (2300, .9)]))
        return s * np.minimum(1, t / 0.4) * np.clip((length - t) / (length * 0.5), 0, 1) * 0.5


class Song:
    """Mesa de som. `sidechain`: quanto os canais musicais abaixam a cada bumbo."""

    def __init__(self, name, bpm, bars, seed=1, reverb=1.6, wet=0.5, echo=3, sidechain=0.0):
        self.name, self.bpm, self.bars = name, bpm, bars
        self.bar = 240 / bpm
        self.step = self.bar / 16
        self.n = int((bars * self.bar + 2.2) * SR)          # sobra para o reverb terminar antes de recomeçar
        self.kit = Kit(seed)
        self.dry = {b: np.zeros((2, self.n), np.float32) for b in ('drums', 'music')}
        self.rev, self.dly = np.zeros((2, self.n), np.float32), np.zeros((2, self.n), np.float32)
        self.reverb, self.wet, self.echo, self.sidechain, self.kicks = reverb, wet, echo, sidechain, []

    def at(self, bar, step=0):
        return bar * self.bar + step * self.step

    def put(self, sig, bar, step=0, vol=1.0, pan=0.0, rev=0.0, dly=0.0, bus='music'):
        i = int(self.at(bar, step) * SR)
        sig = sig[:max(0, self.n - i)]
        if not len(sig):
            return
        g = np.array([np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)], np.float32)[:, None] * 1.2 * vol
        st = sig.astype(np.float32)[None] * g
        j = i + len(sig)
        self.dry[bus][:, i:j] += st
        if rev:
            self.rev[:, i:j] += st * rev
        if dly:
            self.dly[:, i:j] += st * dly

    def play(self, inst, bar, notes, vol=1.0, args=(), **kw):
        """notes: (passo, semitom, duração em passos)."""
        for step, semi, ln in notes:
            self.put(self.kit(inst, semi, round(ln * self.step, 4), *args), bar, step, vol, **kw)

    def hits(self, sound, bar, pattern, vol=1.0, **kw):
        """Bateria por desenho: 'X' forte, 'x' normal, 'o' fraca, '.' nada (a linha inteira é um compasso)."""
        k = 16 / len(pattern)
        for i, c in enumerate(pattern):
            if c != '.':
                self.put(sound, bar, i * k, vol * {'X': 1.15, 'x': 0.9, 'o': 0.5}[c], bus='drums', **kw)

    def kick(self, sound, bar, pattern, vol=1.0):
        self.hits(sound, bar, pattern, vol)
        self.kicks += [self.at(bar, i * 16 / len(pattern)) for i, c in enumerate(pattern) if c != '.']

    def master(self, level=-13.5, bass=0.0):
        if self.sidechain:
            t = tm(0.32)
            duck = (1 - self.sidechain * np.exp(-t / 0.09) * np.clip((0.32 - t) / 0.1, 0, 1)).astype(np.float32)
            g = np.ones(self.n, np.float32)
            for k in self.kicks:
                i = int(k * SR)
                m = min(len(duck), self.n - i)
                g[i:i + m] = np.minimum(g[i:i + m], duck[:m])
            self.dry['music'] *= g
            self.dly *= g
        rng = np.random.default_rng(7)
        t = tm(self.reverb)
        out = np.zeros((2, self.n))
        d = int(self.echo * self.step * SR)
        for c in (0, 1):
            for k in range(1, 5):                            # eco que passa de um lado para o outro
                src = self.dly[(c + k) % 2]
                wet_k = np.zeros(self.n)
                if d * k < self.n:
                    wet_k[d * k:] = src[:self.n - d * k] * 0.55 ** k
                out[c] += lp(wet_k, 5200, 1)
            ir = lp(rng.standard_normal(len(t)), 6500, 1) * np.exp(-t / (self.reverb * 0.28))
            ir = hp(ir, 220) / np.sqrt(np.sum(ir ** 2))
            out[c] += fftconvolve(self.rev[c], ir)[:self.n] * self.wet
            out[c] += self.dry['drums'][c] + self.dry['music'][c]
            out[c] = hp(out[c], 28)
        mid, side = (out[0] + out[1]) / 2, (out[0] - out[1]) / 2
        side = hp(side, 140) * 1.7                           # graves no centro, o resto mais aberto
        out = balance(np.stack([mid + side, mid - side]), bass=bass)
        # nível médio igual em todas as músicas, depois um limitador com antecipação
        body = out[:, int(self.n * 0.2):int(self.n * 0.9)]
        out *= 10 ** (level / 20) / np.sqrt(np.mean(body ** 2))
        out = np.tanh(out * 0.9) / 0.9
        win = int(0.004 * SR)
        peak = np.max(np.abs(out), axis=0)
        blocks = np.pad(peak, (0, -len(peak) % win)).reshape(-1, win).max(axis=1)
        near = np.maximum.reduce([np.roll(blocks, k) for k in (-2, -1, 0, 1)])
        gain = np.minimum(1, 0.89 / np.maximum(near, 1e-6))
        gain = np.interp(np.arange(self.n), (np.arange(len(gain)) + 0.5) * win, gain)
        out *= gain
        fade = int(0.6 * SR)
        out[:, -fade:] *= np.linspace(1, 0, fade)
        return np.clip(out, -0.94, 0.94).T.astype(np.float32)
