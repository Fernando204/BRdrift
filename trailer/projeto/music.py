"""Trilha original do trailer (estilo "drift phonk"): 808, palmas, chimbal e o cowbell característico.

Compasso = 52 quadros a 30 fps (1,7333 s, ~138,5 BPM): os cortes do vídeo caem na batida.
Seções (em compassos): 0-4 intro abafada + riser · 4-12 drop · 12-18 oficina (pad, cowbell baixo)
· 18-24 praia (cowbell de volta, riser e um tempo de silêncio) · 24-30 drop 2 · 30-35 final.
"""
import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, sosfilt, fftconvolve

SR = 44100
BAR = 52 / 30
BEAT = BAR / 4
STEP = BAR / 16
TOTAL = 35 * BAR + 2.5
N = int(TOTAL * SR)
rng = np.random.default_rng(20261129)

L = np.zeros(N); R = np.zeros(N)
send_l = np.zeros(N); send_r = np.zeros(N)       # reverb


def at(bar, step=0):
    return bar * BAR + step * STEP


def put(sig, t, gain=1.0, pan=0.0, rev=0.0, haas=0.0):
    i = int(t * SR)
    if i >= N:
        return
    sig = sig[: N - i] * gain
    gl, gr = np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)
    L[i:i + len(sig)] += sig * gl
    d = int(haas * SR)
    j = min(N, i + d + len(sig))
    R[i + d:j] += sig[: j - i - d] * gr
    if rev:
        send_l[i:i + len(sig)] += sig * gl * rev
        send_r[i:i + len(sig)] += sig * gr * rev


def env(n, a, d):
    t = np.arange(n) / SR
    e = np.exp(-t / d)
    if a > 0:
        e *= np.clip(t / a, 0, 1)
    return e


def bp(x, lo, hi, order=2):
    return sosfilt(butter(order, [lo, hi], btype='band', fs=SR, output='sos'), x)


def hp(x, f, order=2):
    return sosfilt(butter(order, f, btype='high', fs=SR, output='sos'), x)


def lp(x, f, order=2):
    return sosfilt(butter(order, f, btype='low', fs=SR, output='sos'), x)


# ------------------------------------------------------------------ instrumentos
def kick():
    n = int(0.35 * SR); t = np.arange(n) / SR
    f = 48 + 110 * np.exp(-t / 0.03)
    s = np.sin(2 * np.pi * np.cumsum(f) / SR) * env(n, 0.001, 0.12)
    click = hp(rng.standard_normal(n), 2000) * env(n, 0, 0.004) * 0.5
    return np.tanh(2.2 * (s + click))


def bass808(freq, length, glide_from=None):
    n = int(length * SR); t = np.arange(n) / SR
    f = np.full(n, freq)
    if glide_from:
        f = freq + (glide_from - freq) * np.exp(-t / 0.06)
    s = np.sin(2 * np.pi * np.cumsum(f) / SR)
    e = env(n, 0.004, length * 0.7)
    e[-int(0.02 * SR):] *= np.linspace(1, 0, int(0.02 * SR))
    return np.tanh(2.8 * s * e) * 0.9


def clap():
    n = int(0.35 * SR)
    x = rng.standard_normal(n)
    e = np.zeros(n)
    for k, off in enumerate([0, 0.011, 0.022]):     # três batidas rápidas de palma
        i = int(off * SR)
        e[i:] += env(n - i, 0, 0.012 if k < 2 else 0.09)
    s = bp(x, 900, 5000) * e
    body = np.sin(2 * np.pi * 190 * np.arange(n) / SR) * env(n, 0, 0.05) * 0.35
    return (s + body) * 0.9


def hat(open_=False):
    n = int((0.25 if open_ else 0.05) * SR)
    x = hp(rng.standard_normal(n), 7000, 4)
    return x * env(n, 0, 0.09 if open_ else 0.012) * 0.6


def cowbell(semi, length=0.28, bright=1.0):
    """Cowbell da 808: duas ondas quadradas (540/800 Hz) num passa-faixa."""
    n = int(length * SR); t = np.arange(n) / SR
    r = 2 ** (semi / 12)
    sq = np.sign(np.sin(2 * np.pi * 540 * r * t)) + np.sign(np.sin(2 * np.pi * 800 * r * t))
    s = bp(sq, 450 * r, 2600 * r * bright) * (env(n, 0.001, 0.035) * 0.6 + env(n, 0.001, 0.18) * 0.4)
    return s * 0.55


def pad(semis, length):
    n = int(length * SR); t = np.arange(n) / SR
    s = np.zeros(n)
    for semi in semis:
        f = 220 * 2 ** (semi / 12)
        for det in (-0.12, 0.0, 0.11):
            s += 2 * ((t * f * 2 ** (det / 12)) % 1) - 1
    s = lp(s / (len(semis) * 3), 1400, 2)
    e = np.minimum(1, t / 0.6) * np.minimum(1, (length - t) / 0.6)
    return s * e


def riser(length):
    n = int(length * SR); t = np.arange(n) / SR
    x = rng.standard_normal(n)
    out = np.zeros(n)
    seg = int(0.05 * SR)
    for i in range(0, n, seg):                       # passa-faixa subindo
        k = i / n
        lo = 300 + 6000 * k ** 2
        out[i:i + seg] = bp(x[i:i + seg] if i else x[:seg], lo, lo * 1.8)[:len(out[i:i + seg])]
    sweep = np.sin(2 * np.pi * np.cumsum(200 + 1400 * (t / length) ** 2) / SR) * 0.25
    return (out * 0.8 + sweep) * (t / length) ** 1.5


def impact():
    n = int(2.4 * SR); t = np.arange(n) / SR
    boom = np.sin(2 * np.pi * np.cumsum(35 + 60 * np.exp(-t / 0.08)) / SR) * env(n, 0.002, 0.7)
    crash = hp(rng.standard_normal(n), 3000) * env(n, 0.001, 0.9) * 0.35
    return np.tanh(1.6 * boom) + crash


# ------------------------------------------------------------------ arranjo
MELODY_A = [(0, 0), (3, 0), (6, 3), (8, 0), (10, -2), (12, 0), (14, 3)]
MELODY_B = [(0, 5), (3, 3), (6, 1), (8, 0), (10, -2), (11, -4), (13, -5)]
BASS = [[(0, 0, 6), (6, 0, 4), (10, 3, 6)], [(0, -2, 6), (6, -2, 4), (10, -4, 6)]]
A1 = 55.0

def bar_has(bar, a, b):
    return a <= bar < b

for bar in range(35):
    two = bar % 2
    intro, drop1, shop, world, drop2, outro = (bar < 4, 4 <= bar < 12, 12 <= bar < 18, 18 <= bar < 24, 24 <= bar < 30, bar >= 30)
    gap = bar == 23                                  # último tempo antes do drop 2 em silêncio
    # cowbell
    if not outro or bar < 32:
        mel = MELODY_A if two == 0 else MELODY_B
        for step, semi in mel:
            if gap and step >= 12:
                continue
            t = at(bar, step)
            if intro:
                c = lp(cowbell(semi), 700 + 2600 * (bar / 4) ** 2)
                put(c, t, 0.9, -0.1, rev=0.35, haas=0.012)
            elif shop:
                put(cowbell(semi), t, 0.35, -0.1, rev=0.5, haas=0.012)
            else:
                put(cowbell(semi), t, 0.85, -0.1, rev=0.25, haas=0.012)
                if drop2:
                    put(cowbell(semi + 7), t, 0.35, 0.3, rev=0.3, haas=0.008)
    # 808 + bumbo
    if drop1 or shop or world or drop2:
        for step, semi, ln in BASS[two]:
            if gap and step >= 12:
                continue
            f = A1 * 2 ** (semi / 12)
            glide = f * 1.5 if step == 10 else None
            put(bass808(f, ln * STEP + 0.05, glide), at(bar, step), 0.75)
            put(kick(), at(bar, step), 0.55)
    # palmas
    if drop1 or shop or world or drop2:
        for step in (4, 12):
            if gap and step == 12:
                continue
            put(clap(), at(bar, step), 0.5, 0.05, rev=0.25)
    # chimbal
    if bar >= 2 and not outro:
        steps = range(0, 16, 2) if (intro or shop) else range(16)
        for step in steps:
            if gap and step >= 12:
                continue
            g = 0.35 if step % 4 == 2 else 0.22
            put(hat(), at(bar, step), g, 0.25 if step % 4 else -0.2)
        if (drop1 or world or drop2) and two == 1 and not gap:   # rufada em tercina no fim do par de compassos
            for k in range(6):
                put(hat(), at(bar, 12) + k * BEAT / 6 * 2, 0.2, 0.3)
        if drop2:
            put(hat(True), at(bar, 14), 0.25, -0.3)
    # pad na oficina
    if shop and bar % 2 == 0:
        put(pad([0, 3, 7] if bar % 4 == 0 else [-2, 2, 5], 2 * BAR), at(bar), 0.22, 0, rev=0.4)

# risers, impactos e o final
put(riser(1.5 * BAR), at(2, 8), 0.45, 0, rev=0.2)
put(riser(1.5 * BAR), at(22, 4), 0.45, 0, rev=0.2)
for b in (4, 24, 30):
    put(impact(), at(b), 0.8, 0, rev=0.3)
put(bass808(A1, 3.0), at(30), 0.8)
put(kick(), at(30), 0.6)
put(impact(), at(33), 0.6, 0, rev=0.5)
put(lp(cowbell(0, 0.6), 1500), at(33), 0.6, 0, rev=0.7)
for b in (31, 32):                                  # ecos do cowbell no fim
    for step, semi in MELODY_A[:3]:
        put(lp(cowbell(semi), 1200), at(b, step), 0.35 * (33 - b), 0, rev=0.6)

# reverb (resposta ao impulso de ruído que decai)
ir_n = int(1.6 * SR)
ir_t = np.arange(ir_n) / SR
ir_l = rng.standard_normal(ir_n) * np.exp(-ir_t / 0.45)
ir_r = rng.standard_normal(ir_n) * np.exp(-ir_t / 0.45)
ir_l, ir_r = lp(ir_l, 6000) * 0.02, lp(ir_r, 6000) * 0.02
L += fftconvolve(send_l, ir_l)[:N]
R += fftconvolve(send_r, ir_r)[:N]

mix = np.stack([L, R], axis=1)
# um tempo de silêncio total antes do drop 2 (o vídeo fica preto nesse tempo)
g0, g1, fade = int(at(23, 12) * SR), int(at(24) * SR), int(0.012 * SR)
mix[g0:g1] *= np.concatenate([np.linspace(1, 0, fade), np.zeros(g1 - g0 - fade)])[:, None]
mix = hp(mix.T, 28).T
# fade final
fade_start = int((34.2 * BAR) * SR)
mix[fade_start:] *= np.linspace(1, 0, N - fade_start)[:, None]
mix = np.tanh(1.15 * mix / np.max(np.abs(mix)) * 1.3) / np.tanh(1.15 * 1.3)
mix *= 0.93 / np.max(np.abs(mix))
wavfile.write('trilha.wav', SR, (mix * 32767).astype(np.int16))
print('ok', round(TOTAL, 2), 's')
