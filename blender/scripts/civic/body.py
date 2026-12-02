# Honda Civic G6 — painéis da carroceria a partir das superfícies de shape.py.
#
# Cada painel é um patch de Coons desenhado no ESPAÇO DE PARÂMETROS de um "domínio" (a faixa lateral em
# (u, z), ou os patches de cima em (s, t)) e levado ao 3D pela função do domínio: os painéis vizinhos
# compartilham a mesma superfície, as bordas seguem exatamente a linha de corte e há uma fresta real
# entre eles (GAP), com a chapa dobrada para dentro (aba) como num carro de verdade.
import bpy, math
import numpy as np
D = bpy.app.driver_namespace
G = D['civic_geom']; SH = D['civic_shape']
catmull, resample, poly_len = G['catmull'], G['resample'], G['poly_len']
S, us, uf, ur, Z_TOP, Z_BOT = SH['S'], SH['us'], SH['uf'], SH['ur'], SH['Z_TOP'], SH['Z_BOT']

GAP = 0.0036               # fresta entre painéis (m)
FLANGE = 0.012             # aba virada para dentro nas bordas
STEP = 0.032               # espaçamento alvo da malha (m)


# ---------------------------------------------------------------- curvas no espaço de parâmetros
class PC:
    """Curva densa no espaço de parâmetros (2D), parametrizada pelo comprimento (0..1)."""

    def __init__(self, pts, smooth=True, n=600):
        pts = np.asarray(pts, float)
        dense = catmull(pts, 40) if (smooth and len(pts) > 2) else np.vstack([np.linspace(pts[i], pts[i + 1], 60, endpoint=False) for i in range(len(pts) - 1)] + [pts[-1:]])
        self.P = resample(dense, n)

    def at(self, t):
        t = np.asarray(t, float); idx = t * (len(self.P) - 1)
        k = np.clip(np.floor(idx).astype(int), 0, len(self.P) - 2); f = (idx - k)[..., None]
        return self.P[k] * (1 - f) + self.P[k + 1] * f

    def rev(self):
        c = PC.__new__(PC); c.P = self.P[::-1].copy(); return c


def line(a, b):
    return PC([a, b], smooth=False)


def poly(*pts, smooth=False):
    return PC(list(pts), smooth=smooth)


def side(y, z):
    """Ponto (u, z) da faixa para uma posição y da lateral."""
    return (float(us(y)), float(z))


def ztop(u, d=0.0):
    return float(Z_TOP(u)) + d


def zbot(u, d=0.0):
    return float(Z_BOT(u)) + d


def band_curve_top(u0, u1, d=0.0, n=60):
    u = np.linspace(u0, u1, n)
    return PC(np.stack([u, Z_TOP(u) + d], 1), smooth=False)


def band_curve_bot(u0, u1, d=0.0, n=60):
    u = np.linspace(u0, u1, n)
    return PC(np.stack([u, Z_BOT(u) + d], 1), smooth=False)


def arc(yc, zc, r, a0, a1, n=48):
    """Arco (na lateral) em parâmetros (u, z): ângulos em graus a partir de +y (frente→trás), anti-horário para cima."""
    a = np.radians(np.linspace(a0, a1, n))
    y = yc + r * np.cos(a); z = zc + r * np.sin(a)
    return PC(np.stack([us(y), z], 1), smooth=False)


def join_pc(*curves):
    P = np.vstack([c.P if i == 0 else c.P[1:] for i, c in enumerate(curves)])
    c = PC.__new__(PC); c.P = resample(P, 800); return c


# ---------------------------------------------------------------- domínios
def dom_band(P):
    return S(P[..., 0], P[..., 1])


class GridDom:
    """Domínio dado por uma grade densa (ns, nt, 3) em (s, t) ∈ [0,1]²: amostragem bilinear."""

    def __init__(self, Gd):
        self.G = Gd

    def __call__(self, P):
        ns, nt = self.G.shape[:2]
        s = np.clip(P[..., 0], 0, 1) * (ns - 1); t = np.clip(P[..., 1], 0, 1) * (nt - 1)
        i = np.clip(np.floor(s).astype(int), 0, ns - 2); j = np.clip(np.floor(t).astype(int), 0, nt - 2)
        fs = (s - i)[..., None]; ft = (t - j)[..., None]
        g = self.G
        return (g[i, j] * (1 - fs) * (1 - ft) + g[i + 1, j] * fs * (1 - ft) + g[i, j + 1] * (1 - fs) * ft + g[i + 1, j + 1] * fs * ft)


# ---------------------------------------------------------------- painel
def coons_param(s0, s1, t0, t1, S_, T_):
    """Coons nas curvas de parâmetros: s0/s1 ao longo de t (avaliadas em T_), t0/t1 ao longo de s (em S_)."""
    A0 = s0.at(T_)[None]; A1 = s1.at(T_)[None]; B0 = t0.at(S_)[:, None]; B1 = t1.at(S_)[:, None]
    s = S_[:, None, None]; t = T_[None, :, None]
    c00, c01, c10, c11 = s0.at(0.0), s0.at(1.0), s1.at(0.0), s1.at(1.0)
    return ((1 - s) * A0 + s * A1 + (1 - t) * B0 + t * B1
            - ((1 - s) * (1 - t) * c00 + (1 - s) * t * c01 + s * (1 - t) * c10 + s * t * c11))


def metric_len(dom, c, n=60):
    return poly_len(dom(c.at(np.linspace(0, 1, n))))


def panel_grid(dom, s0, s1, t0, t1, gap=(GAP, GAP, GAP, GAP), step=STEP, ns=None, nt=None):
    """Grade 3D do painel. gap = (em s=0, s=1, t=0, t=1): metade da fresta em cada borda que é corte."""
    Ls = max(metric_len(dom, t0), metric_len(dom, t1)); Lt = max(metric_len(dom, s0), metric_len(dom, s1))
    ns = ns or max(3, int(math.ceil(Ls / step)) + 1); nt = nt or max(3, int(math.ceil(Lt / step)) + 1)
    e = [g / 2 / max(L, 1e-6) for g, L in zip(gap, (Ls, Ls, Lt, Lt))]
    S_ = np.linspace(e[0], 1 - e[1], ns); T_ = np.linspace(e[2], 1 - e[3], nt)
    return dom(coons_param(s0, s1, t0, t1, S_, T_))


def orient_out(Gd, center=(0.0, 0.0, 0.65)):
    """Garante as normais para fora do carro: devolve (grade, invertida?) — invertida troca t0 e t1."""
    N = G['grid_normals'](Gd)
    c = Gd.reshape(-1, 3).mean(0)
    n = N.reshape(-1, 3).mean(0)
    if np.dot(n, c - np.asarray(center)) < 0:
        return Gd[:, ::-1].copy(), True
    return Gd, False


def grid_with_flange(Gd, depth=FLANGE, edges=(True, True, True, True)):
    """Vértices e faces da grade + aba virada para dentro nas bordas marcadas (s0, s1, t0, t1)."""
    ns, nt = Gd.shape[:2]
    V = [Gd.reshape(-1, 3)]; F = list(G['grid_faces'](ns, nt))
    N = G['grid_normals'](Gd)
    base = ns * nt
    def add_strip(idx, flip):
        nonlocal base
        P = Gd.reshape(-1, 3)[idx]; Nn = N.reshape(-1, 3)[idx]
        inner = P - Nn * depth
        V.append(inner)
        k = len(idx)
        for a in range(k - 1):
            q = (idx[a], idx[a + 1], base + a + 1, base + a)
            F.append(q[::-1] if flip else q)
        base += k
    I = np.arange(ns * nt).reshape(ns, nt)
    if edges[0]: add_strip(list(I[0, :]), False)
    if edges[1]: add_strip(list(I[-1, :]), True)
    if edges[2]: add_strip(list(I[:, 0]), True)
    if edges[3]: add_strip(list(I[:, -1]), False)
    return np.vstack(V), F


# ---------------------------------------------------------------- objetos
REG = {}          # nome -> objeto


def make(name, parts, mat, coll, mirror=None, flange=True, smooth_angle=40, parent=None):
    """Junta várias grades (já orientadas) num objeto. mirror: 'pair' cria _L e _R; 'join' espelha e junta
    as duas metades no mesmo objeto (peças que atravessam o eixo, como o capô)."""
    verts, faces, off = [], [], 0
    def add(Gd, flip=False):
        nonlocal off
        if flange:
            v, f = grid_with_flange(Gd, edges=getattr(Gd, 'edges', (True,) * 4))
        else:
            v = Gd.reshape(-1, 3); f = G['grid_faces'](*Gd.shape[:2])
        if flip: f = [q[::-1] for q in f]
        verts.append(v); faces.extend([tuple(i + off for i in q) for q in f]); off += len(v)
    for Gd in parts: add(Gd)
    V = np.vstack(verts)
    objs = []
    if mirror == 'join':
        R = V.copy(); R[:, 0] *= -1
        n = len(V)
        V = np.vstack([V, R]); faces = faces + [tuple(i + n for i in q[::-1]) for q in faces]
        objs.append(_obj(name, V, faces, mat, coll, smooth_angle, parent))
    elif mirror == 'pair':
        objs.append(_obj(name + '_L', V, faces, mat, coll, smooth_angle, parent and parent[0]))
        R = V.copy(); R[:, 0] *= -1
        objs.append(_obj(name + '_R', R, [q[::-1] for q in faces], mat, coll, smooth_angle, parent and parent[1]))
    else:
        objs.append(_obj(name, V, faces, mat, coll, smooth_angle, parent))
    return objs


def _obj(name, V, faces, mat, coll, smooth_angle, parent):
    old = bpy.data.objects.get(name)
    if old is not None: bpy.data.objects.remove(old)
    ob = G['mesh_from'](name, V, faces, mat, coll=coll)
    if smooth_angle: G['set_auto_smooth'](ob, smooth_angle)
    if parent is not None:
        ob.parent = parent
    REG[ob.name] = ob
    return ob


def weld_center(ob, tol=1e-4):
    """Funde os vértices sobre o eixo (x = 0) das peças espelhadas e juntadas."""
    import bmesh
    bm = bmesh.new(); bm.from_mesh(ob.data)
    center = [v for v in bm.verts if abs(v.co.x) < tol]
    bmesh.ops.remove_doubles(bm, verts=center, dist=tol * 5)
    bm.to_mesh(ob.data); bm.free()


def tag(Gd, edges):
    """Marca quais bordas da grade recebem aba (s0, s1, t0, t1) — eixo de simetria e emendas ocultas, não."""
    class Tagged(np.ndarray):
        pass
    g = Gd.view(Tagged); g.edges = edges
    return g
