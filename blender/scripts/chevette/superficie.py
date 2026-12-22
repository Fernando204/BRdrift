# Superfície da carroceria do Chevette SL (1987-1990) e as ferramentas que recortam as chapas dela.
#
# A lataria inteira é uma só superfície implícita F(x, y, z) = 0 (fora > 0), montada com as medidas tiradas de fotos do carro
# real (perfil, frente e traseira). Cada chapa (capô, porta, para-lama...) é um recorte dessa superfície: por isso chapas
# vizinhas sempre combinam, os dois lados são idênticos e as normais vêm da conta exata, sem ondulação de malha.
#
# Referencial do Blender: metros, chão em z = 0, frente em -Y, esquerda do carro em +X. Tudo é feito do lado esquerdo e espelhado.
import math
import numpy as np
from mathutils.geometry import delaunay_2d_cdt
from mathutils import Vector


# ------------------------------------------------------------------------------------------------ funções básicas
def spline(pontos):
    """Spline cúbica natural pelos pontos (t, v); fora do intervalo segue em linha reta."""
    t, v = (np.array(c, float) for c in zip(*pontos))
    n, h = len(t), np.diff(t)
    A, b = np.eye(n), np.zeros(n)
    for i in range(1, n - 1):
        A[i, i - 1], A[i, i], A[i, i + 1] = h[i - 1], 2 * (h[i - 1] + h[i]), h[i]
        b[i] = 6 * ((v[i + 1] - v[i]) / h[i] - (v[i] - v[i - 1]) / h[i - 1])
    m = np.linalg.solve(A, b)

    def f(q):
        q = np.asarray(q, float)
        i = np.clip(np.searchsorted(t, q) - 1, 0, n - 2)
        a, c, H = t[i + 1] - q, q - t[i], h[i]
        s = (m[i] * a**3 + m[i + 1] * c**3) / (6 * H) + (v[i] / H - m[i] * H / 6) * a + (v[i + 1] / H - m[i + 1] * H / 6) * c
        d0 = (v[1] - v[0]) / h[0] - h[0] * (2 * m[0] + m[1]) / 6
        d1 = (v[-1] - v[-2]) / h[-1] + h[-1] * (m[-2] + 2 * m[-1]) / 6
        return np.where(q < t[0], v[0] + d0 * (q - t[0]), np.where(q > t[-1], v[-1] + d1 * (q - t[-1]), s))
    return f


def suave(a, b, t):
    """0 antes de a, 1 depois de b, com a passagem suave (derivadas nulas nas pontas)."""
    t = np.clip((t - a) / (b - a), 0, 1)
    return t * t * t * (t * (6 * t - 15) + 10)


def smax(a, b, k):
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.maximum(a, b) + h**3 * k / 6


def smin(a, b, k):
    return -smax(-a, -b, k)


# ------------------------------------------------------------------------------------------------ forma do carro
# altura da borda do capô / para-lama, da linha de cintura e da borda da tampa traseira
BORDA = spline([(-1.95, .703), (-1.80, .742), (-1.60, .790), (-1.40, .827), (-1.15, .861), (-.90, .880), (-.60, .884), (0, .885),
                (.50, .888), (.90, .905), (1.15, .932), (1.35, .948), (1.52, .934), (1.70, .904), (1.90, .860)])
COROA = spline([(-1.95, .002), (-1.75, .010), (-1.45, .026), (-1.05, .036), (-.80, .036), (0, .02), (1.2, .012), (1.5, .016), (1.9, .010)])
TETO = spline([(-.50, 1.252), (-.36, 1.295), (-.15, 1.325), (.12, 1.339), (.38, 1.338), (.62, 1.325), (.82, 1.297), (1.00, 1.242), (1.15, 1.19)])
RODA = {'d': (-1.385, .345, .318), 't': (1.005, .336, .313)}     # centro y, meia largura e altura da boca da caixa de roda
EIXO_Z = .289


def lateral(y, z):
    m = .787 - .040 * np.maximum((-y - .85) / 1.05, 0)**2.2 - .036 * np.maximum((y - .85) / 1.05, 0)**2.2
    s = m - .030 * np.maximum((z - .66) / .20, 0)**2 - .030 * np.maximum((.62 - z) / .37, 0)**2
    s = s - .80 * np.maximum(.43 - z, 0)**1.5 * suave(1.25, 1.90, y) * 2.2                # atrás, a saia recolhe para baixo
    for cy, a, b in RODA.values():                                                            # aba dos para-lamas
        rho = np.hypot((y - cy) / a, np.maximum(z - EIXO_Z, 0) / b) * .33 - .33
        s = s + .017 * (1 - suave(.006, .060, rho)) * (.35 + .65 * suave(.24, .44, z))
    return s


def tampo(x, y):
    q = (x / .635)**2
    vinco = .0065 * (1 - suave(.418, .470, x)) * suave(-1.90, -1.55, y) * (1 - suave(-1.02, -.90, y))    # ressalto central do capô
    return BORDA(y) + COROA(y) * (1 - q) + vinco


def frente(x, z):
    d = z - .51
    return -(2.030 - .052 * (x / .74)**2) + np.where(d > 0, .31 * d, -.10 * d)


def traseira(x, z):
    d = z - .55
    return 1.976 - .042 * (x / .755)**2 - np.where(d > 0, .17 * d, 0) - .38 * np.maximum(.46 - z, 0)


def cabine_lado(y, z):
    d = z - .87
    return .724 - .345 * d - .19 * d * d - np.where(y < .15, .040, .010) * ((y - .15) / .85)**2


def parabrisa(x, z):
    return -.888 + 1.065 * (z - .89) + .080 * (x / .65)**2 - .05 * (z - .89) * (1.29 - z)


def vidro_tras(x, z):
    return 1.442 - 1.30 * (z - .95) - .092 * (x / .66)**2 + .10 * (z - .95) * (1.27 - z)


def F(p):
    x, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]
    # corpo
    k_ombro = .115 - .050 * suave(1.1, 1.5, y) - .045 * suave(-.95, -.75, y) * (1 - suave(1.0, 1.2, y)) - .068 * (1 - suave(-1.94, -1.62, y))
    b = smax(x - lateral(y, z), z - tampo(x, y), k_ombro)
    b = smax(b, (frente(x, z) - y) / 1.047, .036)
    b = smax(b, (y - traseira(x, z)) / 1.014, .032)
    # cabine
    c = smax(x - cabine_lado(y, z), z - (TETO(y) - .024 * (x / .55)**2), .080)
    c = smax(c, (parabrisa(x, z) - y) / 1.46, .055)
    c = smax(c, (y - vidro_tras(x, z)) / 1.64, .060)
    c = np.maximum(c, .82 - z)                 # a cabine só existe da cintura para cima
    k = .010 + .055 * suave(.95, 1.25, y) * suave(.58, .70, x)
    return smin(b, c, k)


def normal(p):
    h, g = 2e-4, np.empty_like(p)
    for i in range(3):
        d = np.zeros(3); d[i] = h
        g[:, i] = F(p + d) - F(p - d)
    return g / np.linalg.norm(g, axis=1, keepdims=True)


def raio(o, d, alcance, fora=False):
    """Primeiro ponto da superfície ao longo do raio. fora: a origem está fora do carro (senão, dentro)."""
    o, d = np.broadcast_arrays(np.asarray(o, float), np.asarray(d, float))
    s = -1 if fora else 1
    n = 260; ts = np.linspace(0, alcance, n)
    v = np.stack([F(o + d * t) for t in ts], 1) * s
    troca = (v[:, :-1] <= 0) & (v[:, 1:] > 0)
    i = np.where(troca.any(1), troca.argmax(1), n - 2)
    a, b = ts[i], ts[i + 1]
    for _ in range(26):
        m = (a + b) / 2
        dentro = F(o + d * m[:, None]) * s <= 0
        a, b = np.where(dentro, m, a), np.where(dentro, b, m)
    return o + d * a[:, None]


def gruda(p):
    """Leva os pontos à superfície pelo caminho mais curto."""
    for _ in range(12): p = p - normal(p) * F(p)[:, None]
    return p


def aneis(curva, distancias):
    """Linhas paralelas por fora de um contorno fechado: seguram a malha onde o vidro encontra a lataria."""
    N = normal(curva); T = np.roll(curva, -1, 0) - np.roll(curva, 1, 0); L = np.cross(T, N); L /= np.linalg.norm(L, axis=1, keepdims=True)
    if ((curva - curva.mean(0)) * L).sum() < 0: L = -L
    out, p, a = [], curva, 0
    for d in distancias: p = gruda(p + L * (d - a)); a = d; out.append(p)
    return np.vstack(out)


# ------------------------------------------------------------------------------------------------ projeções 2D <-> superfície
class Lado:
    """(y, z) visto de lado."""
    @staticmethod
    def para(p): return p[:, 1:3].copy()
    @staticmethod
    def de(q): return raio(np.c_[np.full(len(q), 1.0), q[:, 0], q[:, 1]], (-1, 0, 0), 1.0, True)


class Cima:
    """(x, y) visto de cima."""
    @staticmethod
    def para(p): return p[:, :2].copy()
    @staticmethod
    def de(q): return raio(np.c_[q[:, 0], q[:, 1], np.full(len(q), 1.5)], (0, 0, -1), 1.3, True)


class Volta:
    """(y, ângulo) em torno de um eixo dentro do para-lama: cobre a lateral e o ombro até o corte do capô ou da tampa.
    Perto das pontas do carro os raios abrem para a frente/trás, para também cobrir a dobra em cima do farol e da lanterna."""
    X0, Z0, R, YA, YB, RY = .30, .62, .48, -1.78, 1.74, .36
    @classmethod
    def para(c, p):
        y, r = p[:, 1], np.hypot(p[:, 0] - c.X0, p[:, 2] - c.Z0); y0 = np.clip(y, c.YA, c.YB)
        return np.c_[y0 + np.arctan2(y - y0, r) * c.RY, np.arctan2(p[:, 2] - c.Z0, p[:, 0] - c.X0) * c.R]
    @classmethod
    def de(c, q):
        t, y0 = q[:, 1] / c.R, np.clip(q[:, 0], c.YA, c.YB); f = (q[:, 0] - y0) / c.RY
        return raio(np.c_[np.full(len(q), c.X0), y0, np.full(len(q), c.Z0)], np.c_[np.cos(t) * np.cos(f), np.sin(f), np.sin(t) * np.cos(f)], .9)


class Ponta:
    """(u, z) desenrolando a frente (s = -1) ou a traseira (s = 1), com os cantos."""
    A, R = .60, .15
    def __init__(self, s): self.s, self.y0 = s, 1.78 * s
    def raios(self, q):
        u, z = q[:, 0], q[:, 1]
        t = np.maximum(np.abs(u) - self.A, 0) / self.R
        o = np.c_[np.clip(u, -self.A, self.A), np.full(len(u), self.y0), z]
        return o, np.c_[np.sign(u) * np.sin(t), self.s * np.cos(t), 0 * t]
    def de(self, q): return raio(*self.raios(q), .6)
    def para(self, p):
        dx = np.maximum(np.abs(p[:, 0]) - self.A, 0); dy = (p[:, 1] - self.y0) * self.s
        u = np.where(dx > 0, np.sign(p[:, 0]) * (self.A + np.arctan2(dx, dy) * self.R), p[:, 0])
        return np.c_[u, p[:, 2]]


# ------------------------------------------------------------------------------------------------ curvas
def rala(p, passo, fechada=False, giro=13):
    """Reamostra uma linha com passo uniforme nas retas e mais pontos nas curvas (um a cada `giro` graus), preservando as pontas."""
    q = np.vstack([p, p[:1]]) if fechada else np.asarray(p, float)
    d = np.diff(q, axis=0); c = np.linalg.norm(d, axis=1); k = np.r_[True, c > 1e-9]; q = q[k]; d = np.diff(q, axis=0); c = np.linalg.norm(d, axis=1)
    t = d / c[:, None]; g = np.degrees(np.arccos(np.clip((t[1:] * t[:-1]).sum(1), -1, 1))); g = np.minimum(np.where(g < 1, 0, g), 20)
    emenda = min(math.degrees(math.acos(max(-1, min(1, float(t[-1] @ t[0]))))), 20) if fechada else 0
    w = c / passo + (np.r_[emenda, g] + np.r_[g, emenda]) / 2 / giro
    s = np.r_[0, np.cumsum(w)]; n = max(int(round(s[-1])), 1); u = np.linspace(0, s[-1], n + 1)
    r = np.stack([np.interp(u, s, q[:, i]) for i in range(q.shape[1])], 1)
    return r[:-1] if fechada else r


def polilinha(vertices, fechada=True, arco=7):
    """Vértices (a, b, raio) com os cantos arredondados."""
    v = [np.array(p[:2], float) for p in vertices]; r = [p[2] if len(p) > 2 else 0 for p in vertices]
    n, out = len(v), []
    for i in range(n):
        if r[i] <= 0 or (not fechada and i in (0, n - 1)): out.append(v[i][None]); continue
        a, b = v[i - 1] - v[i], v[(i + 1) % n] - v[i]
        la, lb = np.linalg.norm(a), np.linalg.norm(b); a, b = a / la, b / lb
        ang = math.acos(np.clip(a @ b, -1, 1)); d = min(r[i] / math.tan(ang / 2), .49 * la, .49 * lb); R = d * math.tan(ang / 2)
        c = v[i] + (a + b) / np.linalg.norm(a + b) * R / math.sin(ang / 2)
        p0, p1 = v[i] + a * d - c, v[i] + b * d - c
        w = math.acos(np.clip(p0 @ p1 / R / R, -1, 1)); m = max(int(arco * w / 1.5) + 2, 3)
        out.append(np.array([c + (p0 * math.sin((1 - t) * w) + p1 * math.sin(t * w)) / math.sin(w) for t in np.linspace(0, 1, m)]))
    return np.vstack(out)


def dentro(poli, q):
    x, y = q[:, 0][:, None], q[:, 1][:, None]
    a, b = poli, np.roll(poli, -1, 0)
    c = ((a[:, 1] > y) != (b[:, 1] > y)) & (x < (b[:, 0] - a[:, 0]) * (y - a[:, 1]) / np.where(b[:, 1] == a[:, 1], 1e-12, b[:, 1] - a[:, 1]) + a[:, 0])
    return c.sum(1) % 2 == 1


def distancia(poli, q):
    a, b = poli, np.roll(poli, -1, 0); ab = b - a
    t = np.clip(((q[:, None] - a) * ab).sum(2) / np.maximum((ab**2).sum(1), 1e-15), 0, 1)
    return np.linalg.norm(q[:, None] - (a + t[..., None] * ab), axis=2).min(1)


# ------------------------------------------------------------------------------------------------ malhas
class Malha:
    """Pedaços com vértices, faces, material por face e normal por vértice de face."""
    def __init__(self): self.v, self.f, self.m, self.n, self.t = [], [], [], [], 0

    def junta(self, v, f, mat, n):
        """n: normal por vértice (Nx3)."""
        v, n = np.asarray(v, float), np.asarray(n, float)
        for q in f:
            self.f.append([i + self.t for i in q]); self.m.append(mat); self.n.extend(n[list(q)])
        self.v.append(v); self.t += len(v)
        return self

    def mais(self, outra):
        for q, m in zip(outra.f, outra.m): self.f.append([i + self.t for i in q]); self.m.append(m)
        self.n.extend(outra.n); self.v.extend(outra.v); self.t += outra.t
        return self

    def verts(self): return np.vstack(self.v)

    def espelho(self):
        o = Malha(); o.t = self.t; o.m = list(self.m); o.v = [self.verts() * (-1, 1, 1)]
        k = 0
        for q in self.f:
            o.f.append(q[::-1]); o.n.extend(np.array(self.n[k:k + len(q)])[::-1] * (-1, 1, 1)); k += len(q)
        return o


FOLGA, QUINA, ABA = .0026, .0022, .013      # meia folga entre chapas, arredondado da borda e dobra para dentro (m)


def chapa(proj, trechos, mat, grade=(.05, .02), furos=(), extras=None, avesso=None, fora=0.0, aba=ABA, fundo=.011):
    """
    Recorte da superfície. trechos: [(pontos 3D na superfície, tipo)], em volta, cada um terminando onde começa o próximo.
      'junta': borda de chapa móvel (folga, quina arredondada e dobra); 'dobra': borda livre, sem folga; 'solda': emenda lisa com a vizinha.
    furos: linhas fechadas 3D (viram bordas do tipo dobra). avesso: material da face de dentro, a `fundo` metros da chapa
    (mais fundo nas chapas grandes, senão atravessa a pintura nas versões simplificadas de longe). fora: afasta da superfície (m).
    """
    M = Malha()
    lacos = []
    for lista in [trechos] + [[(f, 'dobra')] for f in furos]:
        P, D = [], []                    # ponto, (recuo, tem dobra, início de trecho, tamanho da dobra)
        for pts, tipo in lista:
            fecha = len(lista) == 1
            q = pts if fecha else pts[:-1]
            P.append(q); D += [(FOLGA if tipo == 'junta' else 0, tipo != 'solda', k == 0 and not fecha, .034 if tipo == 'arco' else aba) for k in range(len(q))]
        P = np.vstack(P); recuo = np.array([d[0] for d in D]); tem = np.array([d[1] for d in D]); dobra = np.array([d[3] for d in D])
        N = normal(P)
        q = proj.para(P); area = np.sum(q[:, 0] * np.roll(q[:, 1], -1) - np.roll(q[:, 0], -1) * q[:, 1]) / 2
        # sentido real em 3D: soma dos produtos vetoriais contra a normal
        c = P.mean(0); s3 = np.sum(np.cross(P - c, np.roll(P, -1, 0) - c) * N)
        s = np.sign(s3) * (1 if lista is trechos else -1)
        e = np.roll(P, -1, 0) - P; e /= np.maximum(np.linalg.norm(e, axis=1, keepdims=True), 1e-12)
        ant = np.roll(e, 1, 0)
        la, lb = np.cross(N, ant) * s, np.cross(N, e) * s         # para dentro da chapa, em cada aresta
        ra, rb = np.roll(recuo, 1), recuo; ta, tb = np.roll(tem, 1), tem
        def desloca(extra):
            a, b = ra + ta * extra, rb + tb * extra
            cos = np.clip((la * lb).sum(1), -1, 1); det = np.maximum(1 - cos**2, 1e-9)
            reto = cos > .995
            u = np.where(reto, (a + b) / 2, (a - b * cos) / det); w = np.where(reto, 0, (b - a * cos) / det)
            v = la * u[:, None] + lb * w[:, None]
            t = np.linalg.norm(v, axis=1); lim = 3 * np.maximum(a, b) + 1e-9
            return v * np.minimum(1, lim / np.maximum(t, 1e-12))[:, None]
        A = P + desloca(QUINA); B = P + desloca(0)
        out = -(la + lb); out /= np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-9)
        lacos.append((A, B, N, out, tb, s, dobra))
    base = lacos[0][0]
    contorno2 = [proj.para(l[0]) for l in lacos]
    # pontos internos
    q = contorno2[0]; lo, hi = q.min(0), q.max(0)
    gx = np.linspace(lo[0], hi[0], max(int((hi[0] - lo[0]) / grade[0]) + 1, 2)); gy = np.linspace(lo[1], hi[1], max(int((hi[1] - lo[1]) / grade[1]) + 1, 2))
    G = np.stack(np.meshgrid(gx, gy, indexing='ij'), -1).reshape(-1, 2)
    if extras is not None and len(extras):
        E = proj.para(extras)
        G = G[~((np.abs(G[:, None] - E[None]) < .6 * np.array(grade)).all(2).any(1))]
        G = np.vstack([E, G])
    marg = .35 * min(grade)
    ok = np.ones(len(G), bool)
    for i, c in enumerate(contorno2):
        ins = dentro(c, G); ok &= (ins if i == 0 else ~ins) & (distancia(c, G) > marg)
    G = G[ok]
    V2 = np.vstack(contorno2 + [G]); ar, k = [], 0
    for c in contorno2: n = len(c); ar += [(k + i, k + (i + 1) % n) for i in range(n)]; k += n
    V, _, T, orig, *_ = delaunay_2d_cdt([Vector(v) for v in V2], ar, [], 0, 1e-7)
    V = np.array([tuple(v) for v in V]); T = np.array(T, int)
    cen = V[T].mean(1); ok = dentro(contorno2[0], cen)
    for c in contorno2[1:]: ok &= ~dentro(c, cen)
    T = T[ok]
    P3 = np.empty((len(V), 3)); nb = sum(len(c) for c in contorno2); borda = np.vstack([l[0] for l in lacos])
    fonte = np.array([min(o) if len(o) else -1 for o in orig])
    eb = (fonte >= 0) & (fonte < nb)
    P3[eb] = borda[fonte[eb]]
    if (~eb).any(): P3[~eb] = proj.de(V[~eb])
    N3 = normal(P3)
    a, b, c = P3[T[:, 0]], P3[T[:, 1]], P3[T[:, 2]]
    inv = (np.cross(b - a, c - a) * N3[T].sum(1)).sum(1) < 0
    T[inv] = T[inv][:, ::-1]
    M.junta(P3 + N3 * fora, [tuple(t) for t in T], mat, N3)
    if aba:
        for A, B, N, out, tb, s, dobra in lacos:
            n = len(A); r1 = B - N * QUINA * .9; r2 = B - N * dobra[:, None]
            nq = N + out; nq /= np.linalg.norm(nq, axis=1, keepdims=True)
            vv = np.vstack([A, r1, r2]) + np.tile(N * fora, (3, 1)); nn = np.vstack([N, nq, out]); fs = []
            for i in range(n):
                j = (i + 1) % n
                if not tb[i]: continue
                for h in (0, 1):
                    f = (i + h * n, i + (h + 1) * n, j + (h + 1) * n, j + h * n)
                    fs.append(f if s > 0 else f[::-1])
            M.junta(vv, fs, mat, nn)
    if avesso:
        M.mais(_avesso(proj, lacos, avesso, fora, fundo))
    return M


def _avesso(proj, lacos, mat, fora, rec=.011, g=.085):
    M = Malha(); C = []
    for A, *_ in lacos: C.append(rala(A, .045, True))
    C2 = [proj.para(c) for c in C]
    lo, hi = C2[0].min(0), C2[0].max(0)
    G = np.stack(np.meshgrid(np.arange(lo[0] + g / 2, hi[0], g), np.arange(lo[1] + g / 2, hi[1], g * .6), indexing='ij'), -1).reshape(-1, 2)
    ok = np.ones(len(G), bool)
    for i, c in enumerate(C2):
        ins = dentro(c, G); ok &= (ins if i == 0 else ~ins) & (distancia(c, G) > g * .3)
    G = G[ok]; V2 = np.vstack(C2 + [G]); ar, k = [], 0
    for c in C2: n = len(c); ar += [(k + i, k + (i + 1) % n) for i in range(n)]; k += n
    V, _, T, orig, *_ = delaunay_2d_cdt([Vector(v) for v in V2], ar, [], 0, 1e-7)
    V = np.array([tuple(v) for v in V]); T = np.array(T, int); cen = V[T].mean(1); ok = dentro(C2[0], cen)
    for c in C2[1:]: ok &= ~dentro(c, cen)
    T = T[ok]; nb = sum(map(len, C2)); fonte = np.array([min(o) if len(o) else -1 for o in orig]); eb = (fonte >= 0) & (fonte < nb)
    P3 = np.empty((len(V), 3)); P3[eb] = np.vstack(C)[fonte[eb]]
    if (~eb).any(): P3[~eb] = proj.de(V[~eb])
    N3 = normal(P3); a, b, c = P3[T[:, 0]], P3[T[:, 1]], P3[T[:, 2]]
    inv = (np.cross(b - a, c - a) * N3[T].sum(1)).sum(1) > 0
    T[inv] = T[inv][:, ::-1]
    Q = P3 + N3 * (fora - rec)
    # onde a chapa é côncava ou muito curva, os triângulos largos do avesso sairiam por fora: recolhe os cantos deles
    B = np.array([(1, 1, 1), (4, 1, 1), (1, 4, 1), (1, 1, 4), (1, 1, 0), (0, 1, 1), (1, 0, 1), (3, 1, 0), (1, 3, 0), (0, 3, 1), (0, 1, 3), (3, 0, 1), (1, 0, 3)], float); B /= B.sum(1, keepdims=True)
    for _ in range(14):
        f = F(np.einsum('kj,tjc->tkc', B, Q[T]).reshape(-1, 3)).reshape(len(T), -1).max(1) + .0065 - min(fora, 0); r = f > 0
        if not r.any(): break
        p = np.zeros(len(Q))
        for j in range(3): np.maximum.at(p, T[r, j], f[r])
        Q -= N3 * p[:, None]
    return M.junta(Q, [tuple(t) for t in T], mat, -N3)


def perfilado(P, mats, ref, fechada=False, tampas=False, vinco=38):
    """Grade P[linha, coluna] (perfil varrido). mats: material de cada faixa entre linhas; ref: para onde fica o lado de fora
    (uma direção por coluna). fechada: a última coluna emenda na primeira. Vincos acima do ângulo ficam vivos."""
    M = Malha(); R, C = P.shape[:2]
    prox = np.roll(P, -1, 1) if fechada else np.concatenate([P[:, 1:], P[:, -1:]], 1)
    ante = np.roll(P, 1, 1) if fechada else np.concatenate([P[:, :1], P[:, :-1]], 1)
    T = prox - ante
    seg = np.cross((T[:-1] + T[1:]) / 2, P[1:] - P[:-1]); seg /= np.maximum(np.linalg.norm(seg, axis=2, keepdims=True), 1e-15)
    ref = np.broadcast_to(np.asarray(ref, float), (C, 3))
    comp = np.linalg.norm(P[1:] - P[:-1], axis=2)
    s = np.sign(((seg * ref).sum(2) * comp).sum()) or 1
    seg *= s; lim = math.cos(math.radians(vinco))
    for r in range(R - 1):
        a, b = seg[r].copy(), seg[r].copy()
        if r > 0: k = (seg[r] * seg[r - 1]).sum(1).mean() > lim; a = a + seg[r - 1] if k else a
        if r < R - 2: k = (seg[r] * seg[r + 1]).sum(1).mean() > lim; b = b + seg[r + 1] if k else b
        a /= np.linalg.norm(a, axis=1, keepdims=True); b /= np.linalg.norm(b, axis=1, keepdims=True)
        fs = []
        for c in range(C if fechada else C - 1):
            d = (c + 1) % C; f = (c, d, d + C, c + C); fs.append(f if s > 0 else f[::-1])
        M.junta(np.vstack([P[r], P[r + 1]]), fs, mats[r] if isinstance(mats, (list, tuple)) else mats, np.vstack([a, b]))
    if tampas:
        for c, k in ((0, 1), (C - 1, -1)):
            q = P[:, c]; n = -T[:, c].mean(0) * k; n = n / np.linalg.norm(n)
            area = np.sum(np.cross(q - q.mean(0), np.roll(q, -1, 0) - q.mean(0)) @ n)
            f = tuple(range(R)); M.junta(q, [f if area > 0 else f[::-1]], mats[-1] if isinstance(mats, (list, tuple)) else mats, np.tile(n, (R, 1)))
    return M
