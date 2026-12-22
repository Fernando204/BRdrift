# Body-kit "Drift" do Chevette SL: aerofólio, para-choques, duas saias e persiana do vidro traseiro, cada um um objeto Kit_Drift_*
# independente na coleção Body_Kit (o jogo esconde ao carregar e mostra quando a peça está instalada; vehicles.config.js -> bodyKit).
#
#   blender -b blender/chevette.blend --python blender/scripts/chevette/kit_drift.py -- <saída>.blend [<saída>.glb]
# Depois: copiar para blender/chevette.blend e blender/export/chevette.glb; npm run optimize:chevette, npm run lods, npm run embed, npm run build.
# Rodar de novo só refaz os Kit_Drift_*; nenhum outro objeto do carro é alterado. Se a lataria for refeita (construir.py), rodar em seguida.
#
# O encaixe é calculado na mesma superfície da lataria (superficie.py): cada peça nasce a uma distância conhecida da chapa, sem medir malha.
# Desenho inspirado nos kits de fibra feitos para o Chevette 83 em diante (fotos de um carro azul de drift), sem os alargadores de para-lama:
# as peças terminam na boca original das caixas de roda. Fundo das peças a ~15 cm do chão: com a suspensão toda baixa (-13 cm) não encosta.
import bpy, math, os, sys
import numpy as np
from mathutils import Vector
from mathutils.geometry import delaunay_2d_cdt
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import superficie as S
from superficie import Malha, perfilado, polilinha, rala, dentro, distancia, suave, spline, smax

PINT, PLA, FOS, CRO, REF, LEN, ACO = 'Pintura_Branca', 'Plastico_Preto', 'Plastico_Preto_Fosco', 'Cromado', 'Refletor_Cromado', 'Lente_Farol', 'Ferro_Freio'
A = np.array
objetos = {}


def guarda(nome, *malhas):
    M = objetos.setdefault('Kit_Drift_' + nome, Malha())
    for m in malhas: M.mais(m)


def unit(v): return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


# ------------------------------------------------------------------------------------------------ casca: chapa grossa sobre f(s, z)
def casca(f, contorno, mat, furos=(), extras=None, grade=(.045, .03), quina=.004, fundo=lambda q: .03, matborda=None, borda=True):
    """
    Recorte da superfície f(q) -> (pontos, normais, direção para dentro). contorno e furos: linhas fechadas (s, z).
    As bordas têm quina arredondada e parede de `fundo` metros para dentro: a peça tem espessura real nas bocas e nas pontas.
    matborda(q): material da parede em cada ponto (padrão: o da peça).
    """
    M = Malha(); C2 = []
    for k, c in enumerate([contorno, *furos]):
        c = np.asarray(c, float); a = np.sum(c[:, 0] * np.roll(c[:, 1], -1) - np.roll(c[:, 0], -1) * c[:, 1])
        if (a < 0) == (k == 0): c = c[::-1]                                         # material sempre à esquerda do sentido da linha
        e = unit(np.roll(c, -1, 0) - c); n = np.c_[-e[:, 1], e[:, 0]]; na = np.roll(n, 1, 0)
        m = n + na; m = m / np.maximum((m * n).sum(1, keepdims=True), .45)            # encontro das duas paralelas
        i2 = c + m * (quina if borda else 0); C2.append(i2)
        if borda:
            P, N, D = f(c); PA, NA, _ = f(i2)
            out = unit(f(c - unit(m) * .001)[0] - f(c + unit(m) * .001)[0])
            h = np.array([fundo(q) for q in c])[:, None]
            r1, r2 = P + D * quina, P + D * h
            L = [PA, r1, r2]; NN = [NA, unit(N + out), out]; n_ = len(c)
            j = np.roll(np.arange(n_), -1)
            for r in (0, 1):
                fs = {}
                for i in range(n_):
                    q = (i, i + n_, j[i] + n_, j[i])
                    v = np.vstack([L[r], L[r + 1]]); g = np.cross(v[q[1]] - v[q[0]], v[q[3]] - v[q[0]])
                    if g @ (NN[r] + NN[r + 1])[i] < 0: q = q[::-1]
                    fs.setdefault(matborda(c[i]) if r and matborda else mat, []).append(q)
                for mm, ff in fs.items(): M.junta(np.vstack([L[r], L[r + 1]]), ff, mm, np.vstack([NN[r] if r == 0 else out, NN[r + 1]]))
    lo, hi = C2[0].min(0), C2[0].max(0)
    G = np.stack(np.meshgrid(*[np.linspace(lo[i], hi[i], max(int((hi[i] - lo[i]) / grade[i]) + 1, 2)) for i in (0, 1)], indexing='ij'), -1).reshape(-1, 2)
    if extras is not None:
        E = np.asarray(extras, float)
        for k in range(0, len(G), 500):
            g = G[k:k + 500]; G[k:k + 500][(np.abs(g[:, None] - E[None]) < .55 * A(grade)).all(2).any(1)] = np.nan
        G = np.vstack([E, G[~np.isnan(G[:, 0])]])
    ok = np.ones(len(G), bool)
    for i, c in enumerate(C2): d = dentro(c, G); ok &= (d if i == 0 else ~d) & (distancia(c, G) > .0045)
    V2 = np.vstack(C2 + [G[ok]]); ar, k = [], 0
    for c in C2: n = len(c); ar += [(k + i, k + (i + 1) % n) for i in range(n)]; k += n
    V, _, T, *_ = delaunay_2d_cdt([Vector(v) for v in V2], ar, [], 0, 1e-7)
    V = A([tuple(v) for v in V]); T = A(T, int); cen = V[T].mean(1); ok = dentro(C2[0], cen)
    for c in C2[1:]: ok &= ~dentro(c, cen)
    T = T[ok]; P, N, _ = f(V)
    inv = (np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]) * N[T].sum(1)).sum(1) < 0; T[inv] = T[inv][:, ::-1]
    return M.junta(P, [tuple(t) for t in T], mat, N)


def linhas(zs, s0, s1, passo): return np.stack(np.meshgrid(np.arange(s0, s1 + 1e-6, passo), zs), -1).reshape(-1, 2)


class Volta:
    """Contorno do para-choque visto de cima, desenrolado: s = comprimento a partir do centro (positivo: lado esquerdo)."""
    def __init__(self, sent, y0, bojo, folga, yo, k, fim):
        self.sent = sent
        L = lambda y: np.max([S.lateral(y, np.full_like(y, z)) for z in np.linspace(.20, .52, 9)], 0) + folga
        def G(p): x, y = p[:, 0], p[:, 1]; return smax(x - L(y), (y * sent - (y0 - bojo * (x / .75)**2)), k)
        t = np.linspace(math.pi / 2, .0, 900); d = np.c_[np.cos(t), sent * np.sin(t)]; a, b = np.zeros(900), np.full(900, 1.4)
        for _ in range(45): m = (a + b) / 2; q = G(A([[0, yo]]) + d * m[:, None]) < 0; a, b = np.where(q, m, a), np.where(q, b, m)
        p = A([[0, yo]]) + d * a[:, None]; p = p[p[:, 1] * sent >= fim * sent]
        s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
        self.s = np.linspace(0, s[-1], 500); self.p = np.c_[np.interp(self.s, s, p[:, 0]), np.interp(self.s, s, p[:, 1])]
        g = unit(np.gradient(self.p, axis=0)); n = np.c_[g[:, 1] * -sent, g[:, 0] * sent]; n = n if n[0, 1] * sent > 0 else -n
        q = np.ones(9) / 9; n = np.stack([np.convolve(np.r_[[n[0, i] * (1 if i else -1)] * 0, np.pad(n[:, i], 4, 'edge')], q, 'valid') for i in (0, 1)], 1); n[0] = (0, sent); self.n = unit(n)
        self.fim = self.s[-1]

    def __call__(self, s):
        a = np.abs(s); sg = np.where(s < 0, -1, 1); i = lambda c: np.interp(a, self.s, c)
        ex = np.maximum(a - self.fim, 0)[:, None]; g = unit(self.p[-1] - self.p[-6])
        P = np.c_[i(self.p[:, 0]), i(self.p[:, 1])] + ex * g; N = unit(np.c_[i(self.n[:, 0]), i(self.n[:, 1])])
        P[:, 0] *= sg; N[:, 0] *= sg; return P, N

    def s_do_y(self, y):
        """s, na lateral esquerda, onde o contorno passa por y."""
        k = len(self.s) // 2; o = np.argsort(self.p[k:, 1]); return np.interp(y, self.p[k:, 1][o], self.s[k:][o])

    def s_do_x(self, x): k = int(np.argmax(self.p[:, 0] > .70)); return np.interp(x, self.p[:k, 0], self.s[:k])


def sobre(volta, d):
    """Superfície do para-choque: contorno afastado de d(|s|, z) metros."""
    def ponto(q): P, N = volta(q[:, 0]); return np.c_[P + N * d(np.abs(q[:, 0]), q[:, 1])[:, None], q[:, 1]], N
    def f(q):
        q = np.asarray(q, float); P, N = ponto(q); h = 1.5e-3
        a = ponto(q + (h, 0))[0] - ponto(q - (h, 0))[0]; b = ponto(q + (0, h))[0] - ponto(q - (0, h))[0]
        n = unit(np.cross(a, b)); s = np.sign((n[:, :2] * N).sum(1)); s[s == 0] = 1
        return P, n * s[:, None], np.c_[-N, 0 * N[:, 0]]
    return f


def recuada(f, prof):
    """A mesma superfície, prof metros para dentro."""
    def g(q): P, N, D = f(q); return P + D * prof, N, D
    return g


def boca(nome, lado, folga, z):
    """y da boca da caixa de roda na altura z (lado -1: borda da frente), afastada de `folga`."""
    cy, a, b = S.RODA[nome]; h = np.clip((np.asarray(z, float) - S.EIXO_Z) / (b + folga), 0, .995); return cy + lado * (a + folga) * np.sqrt(1 - h * h)


def simetrica(v):
    """Contorno fechado a partir da metade esquerda, que começa e termina no centro do carro (s = 0)."""
    v = np.asarray(v, float); m = v[::-1] * (-1, 1); return np.vstack([v, m[1:-1] if abs(m[0, 0]) < 1e-9 and abs(m[-1, 0]) < 1e-9 else m])


def espelha2(c): return np.asarray(c) * (-1, 1)


def barra(f, s0, s1, z, prof, larg, esp, mat, n=25, incl=0.0):
    """Régua horizontal dentro de uma boca, acompanhando a curva da peça."""
    s = np.linspace(s0, s1, n); P, _, D = f(np.c_[s, np.full(n, z)]); D = D + (0, 0, incl); U = A([0, 0, 1.0]); a = P + D * prof; b = P + D * (prof + larg)
    R = np.stack([b - U * esp, a - U * esp, a - U * esp * .3 - D * esp * .5, a + U * esp * .3 - D * esp * .5, a + U * esp, b + U * esp])
    return perfilado(R, mat, A([0, 0, 0]) - D, tampas=True)


def caixa_varrida(P, mat, ref):
    """Perfil fechado P[linha, coluna]: repete a primeira linha e fecha as pontas."""
    return perfilado(np.concatenate([P, P[:1]]), mat, ref, tampas=False)


def solido(poli, x0, x1, mat, quina=.0025):
    """Chapa vertical grossa: polígono (y, z) de x0 a x1, com quina quebrada."""
    M = Malha(); p = np.asarray(poli, float); a = np.sum(p[:, 0] * np.roll(p[:, 1], -1) - np.roll(p[:, 0], -1) * p[:, 1]); p = p if a > 0 else p[::-1]
    e = unit(np.roll(p, -1, 0) - p); n = np.c_[e[:, 1], -e[:, 0]]; m = n + np.roll(n, 1, 0); m = m / np.maximum((m * n).sum(1, keepdims=True), .4); i2 = p - m * quina; k = len(p); j = np.roll(np.arange(k), -1)
    V = lambda q, x: np.c_[np.full(k, x), q]
    T = [tuple(t) for t in _tri(i2)]
    M.junta(V(i2, x1), T, mat, np.tile(A([1., 0, 0]), (k, 1))); M.junta(V(i2, x0), [t[::-1] for t in T], mat, np.tile(A([-1., 0, 0]), (k, 1)))
    for i in range(k):
        o = A([0, *n[i]])
        for (qa, xa, na), (qb, xb, nb) in (((i2, x0, A([-1., 0, 0])), (p, x0 + quina, o)), ((p, x0 + quina, o), (p, x1 - quina, o)), ((p, x1 - quina, o), (i2, x1, A([1., 0, 0])))):
            v = A([[xa, *qa[i]], [xa, *qa[j[i]]], [xb, *qb[j[i]]], [xb, *qb[i]]]); nn = unit(A([na + o * .5, na + o * .5, nb + o * .5, nb + o * .5])) if qa is not qb else np.tile(o, (4, 1))
            q = (0, 1, 2, 3); q = q if np.cross(v[1] - v[0], v[3] - v[0]) @ nn.sum(0) > 0 else q[::-1]; M.junta(v, [q], mat, nn)
    return M


def _tri(p):
    n = len(p); V, _, T, o, *_ = delaunay_2d_cdt([Vector(q) for q in p], [(i, (i + 1) % n) for i in range(n)], [], 0, 1e-7)
    T = A(T, int); c = A([tuple(v) for v in V])[T].mean(1); T = T[dentro(p, c)]; m = [min(i) for i in o]
    out = []
    for t in T:
        a, b, c = (p[m[i]] for i in t); out.append([m[i] for i in (t if np.cross(np.r_[b - a, 0], np.r_[c - a, 0])[2] > 0 else t[::-1])])
    return out


exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'kit_drift_pecas.py'), encoding='utf-8').read())

# ------------------------------------------------------------------------------------------------ gravação
G = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'gravar.py'), encoding='utf-8').read()
exec(G[G.index('def cria('):G.index('REMOVIDOS')])
for o in [o for o in bpy.data.objects if o.name.startswith('Kit_Drift_')]: bpy.data.objects.remove(o)
for nome, M in objetos.items():
    o = cria(nome, 'Body_Kit', M); p = M.verts()
    print(f'{nome:40s} {sum(len(f) - 2 for f in M.f):6d} tri', p.min(0).round(3), p.max(0).round(3))
args = sys.argv[sys.argv.index('--') + 1:]
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=args[0], compress=True)
if len(args) > 1:
    C = {'__name__': 'comum', '__file__': os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'importados', 'comum.py')}
    exec(open(C['__file__'], encoding='utf-8').read(), C)
    print('glb', C['exportar'](args[1], ('MESH', 'EMPTY', 'CURVE', 'FONT')))
