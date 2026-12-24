# Quatro aerofólios Ducktail (rabo de pato) do Chevette SL, cada um um objeto Kit_Ducktail_* independente na coleção Body_Kit.
#
#   blender -b blender/chevette.blend --python blender/scripts/chevette/ducktails.py -- <saída>.blend [<saída>.glb]
# Depois: copiar para blender/chevette.blend e blender/export/chevette.glb; npm run optimize:chevette, node tools/build_vehicle_lods.mjs chevette,
# npm run embed, npm run build. Rodar de novo só refaz os Kit_Ducktail_*. Se a lataria for refeita (construir.py), rodar em seguida.
#
# Como as peças de fibra reais para o Chevette 83-93: casca que nasce rente na tampa, sobe em curva côncava até um lábio fino que passa da
# traseira e desce por trás até uma aba fixada na face da tampa. Cada modelo é definido por linhas ao longo do carro, uma função por peça:
#   A pé da frente (na chapa) -> L lábio -> C começo da aba -> D fim da aba (na chapa).
# A, C e D são calculados na própria superfície da lataria (superficie.py): a peça encosta sem atravessar nem flutuar. O lado que
# encosta na tampa não tem malha (nunca aparece).
import bpy, math, os, sys
import numpy as np
AQUI = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, AQUI)
import superficie as S
from superficie import Malha, perfilado, suave, dentro
from mathutils import Vector
from mathutils.geometry import delaunay_2d_cdt

PINT, PLA, BOR, ACO = 'Pintura_Branca', 'Plastico_Preto', 'Borracha_Preta', 'Aco_Porcas'
A = np.array
objetos = {}
K = open(os.path.join(AQUI, 'kit_drift.py'), encoding='utf-8').read()
exec(K[K.index('def _tri('):K.index('exec(open(')])                              # triangulação de polígono, a mesma do kit Drift


def unit(v): return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def guarda(nome, *malhas):
    M = objetos.setdefault('Kit_Ducktail_' + nome, Malha())
    for m in malhas: M.mais(m)


# ------------------------------------------------------------------------------------------------ pontos na lataria
def topo(x, y):
    """Ponto da tampa visto de cima; no ombro do para-lama a queda é forte, então ali vale o ponto mais próximo da chapa."""
    x, y = np.broadcast_arrays(np.asarray(x, float), np.asarray(y, float)); a = np.minimum(np.abs(x), .700)
    p = S.raio(np.c_[a, y, np.full(len(y), 1.5)], (0, 0, -1), 1.0, True); p[:, 0] = np.abs(x); p = np.where((np.abs(x) > .700)[:, None], S.gruda(p), p)
    p[:, 0] *= np.where(x < 0, -1, 1); return p


def tras(x, z):
    """Ponto da face traseira; |x| > 0,70 dá a volta na quina para a lateral."""
    x, z = np.broadcast_arrays(np.asarray(x, float), np.asarray(z, float)); a = np.abs(x); t = np.maximum(a - .690, 0) / .060
    o = np.c_[np.minimum(a, .690), np.full(len(x), 1.84), z]; p = S.raio(o, np.c_[np.sin(t), np.cos(t), 0 * t], .5)
    p[:, 0] *= np.where(x < 0, -1, 1); return p


def normal(p): return S.normal(A(p))      # a superfície já usa |x|


borda = lambda x: S.traseira(np.abs(x), .86)                                    # y da quina de trás da tampa


# ------------------------------------------------------------------------------------------------ a casca
ALT = {}
def secao(x, m):
    """Linha da peça, do pé da frente ao fim da aba, em cada x: matriz [linha, coluna, 3]."""
    a = np.abs(x); sg = np.where(x < 0, -1., 1.)[:, None] * A([1., 0, 0]) + A([0, 1., 1.])
    base = topo(a, m['A'](a)); nA = normal(base); tA = unit(np.cross(nA, A([1., 0, 0]))); tA *= np.sign(tA[:, 1:2])
    L = m['L'](a); g = np.radians(m['ang'](a))[:, None]; e = m['esp']
    tL = np.c_[0 * a, np.cos(g), np.sin(g)]; nL = np.c_[0 * a, -np.sin(g), np.cos(g)]
    d = tras(a, m['D'](a)); nD = normal(d); c = tras(a, m['C'](a)); nC = normal(c)
    chapa, f = m.get('pe', .0035), m['aba']
    bez = lambda p, q, r, s, t: (1 - t)**3 * p + 3 * t * (1 - t)**2 * q + 3 * t * t * (1 - t) * r + t**3 * s
    P = [base + nA * .0006, base + nA * chapa * .55 + tA * .0002, base + nA * chapa + tA * .0022]
    p0 = P[-1]; k = np.linalg.norm(L - p0, axis=1, keepdims=True)
    ka = m['ka'](a)[:, None] if callable(m['ka']) else m['ka']
    for t in np.linspace(0, 1, m['nt'])[1:]: P.append(bez(p0, p0 + tA * k * ka, L - tL * k * m['kl'], L, t))
    for w in np.radians([30, 60, 90, 120, 150, 180]): P.append(L - nL * e / 2 + nL * e / 2 * math.cos(w) + tL * e / 2 * math.sin(w))
    q0 = P[-1]; c1 = c + nC * f; h = np.linalg.norm(q0 - c1, axis=1, keepdims=True); up = unit(np.cross(A([1., 0, 0]), nC)); up *= np.sign(up[:, 2:])
    for t in np.linspace(0, 1, m['nb'])[1:]: P.append(bez(q0, q0 - tL * h * m['kb'], c1 + up * h * m['kc'], c1, t))
    for t in (.5, 1.): z = m['C'](a) * (1 - t) + m['D'](a) * t + (.0018 if t == 1 else 0); r = tras(a, z); P.append(r + normal(r) * f)
    P += [d + nD * f * .55 + (0, 0, .0004), d + nD * .0006]
    return np.stack(P) * sg[None]


def base(q, n=22):
    """Linha da lataria do fim da aba ao pé da frente, no plano da parede da ponta e 3 mm por baixo da chapa (fecha sem fresta)."""
    a, d, l = q[0], q[-1], q[len(q) // 2]; e = a - d; k = np.linalg.norm(e); e = e / k; u = l - d; u = unit(u - e * (u @ e)); o = (a + d) / 2 - u * .06
    g = np.linspace(math.atan2(.06, -k / 2), math.atan2(.06, k / 2), n)[1:-1]
    p = S.raio(np.tile(o, (n - 2, 1)), np.outer(np.cos(g), e) + np.outer(np.sin(g), u), .30); return p + unit(o - p) * .003


def morre(q, m, y=1.835, z=.822, u0=.52):
    """Colunas que levam a última seção (lado esquerdo) até uma linha na lateral do para-lama: a ponteira termina moldada na chapa, sem parede."""
    R = len(q); nt = m['nt'] + 5; s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))]; k0, k1 = 3 + m['nt'] - 2, nt
    u = np.where(np.arange(R) <= k0, u0 * s / s[k0], np.where(np.arange(R) >= k1, u0 + (1 - u0) * (s - s[k1]) / (s[-1] - s[k1]), u0))[:, None]
    c = A([.80, y, z]); e = S.gruda((1 - u)**2 * q[0] + 2 * u * (1 - u) * c + u * u * q[-1]); n = normal(e); out = []
    fim = e + n * .0034
    for w in (.18, .36, .54, .72, .88, 1.):
        g = w * w * (3 - 2 * w); p = q + (fim - q) * A([g, w, w]); f = S.F(p); lim = .0034 * np.minimum(1, w * 6)
        for _ in range(4): p = p + normal(p) * np.maximum(lim - S.F(p), 0)[:, None]
        p[0], p[-1] = q[0] + (e[0] - q[0]) * w, q[-1] + (e[-1] - q[-1]) * w; out.append(p)
    return out + [e + n * .0005]


def casca(m, x0, x1, passo=.040, extras=(), quina=.0024, mats=None, moldada=False):
    """Peça de x0 a x1 com as pontas fechadas por uma parede de quina arredondada."""
    n = max(int(round((x1 - x0) / passo)), 2); x = np.r_[np.linspace(x0, x1, n + 1), [e for e in extras if x0 + .004 < e < x1 - .004]]
    x = np.sort(x); x = x[np.r_[True, np.diff(x) > .0035]]; x[-1] = x1
    P = secao(x, m); R = len(P)
    pontas = []
    for c, viz in ((0, 1), (-1, -2)):
        q = P[:, c]; ax = unit((q - P[:, viz]).mean(0)); ax = unit(ax * A([1, .35, .35]))
        T = np.vstack([q[1:2] - q[:1], q[2:] - q[:-2], q[-1:] - q[-2:-1]]); inw = unit(np.cross(T, ax)); inw *= -np.sign(np.sum(inw[2:8] @ A([0, -.4, 1.])))
        inw[0], inw[-1] = 0, 0; inw[1] *= .3; inw[-2] *= .3
        pontas.append([q + inw * quina * (1 - math.cos(w)) + ax * quina * math.sin(w) for w in np.radians([30, 60, 90])])
    if moldada: pontas[1] = morre(P[:, -1], m)
    G = np.stack([*pontas[0][::-1], *P.transpose(1, 0, 2), *pontas[1]], 1)
    M = perfilado(G, mats or [PINT] * (R - 1), A([0, .3, 1.]), vinco=50)
    for c, s in ((0, -1.), (-1, 1.)):                                               # parede da ponta: contorno da seção fechado pela linha da lataria
        if moldada and c == -1: continue
        q = G[:, c]; b = base(q)
        v = np.vstack([q, b]); ax = unit((q - G[:, 3 if c == 0 else -4]).mean(0) * A([1, .35, .35]))
        e1 = unit(np.cross(A([0, 0, 1.]), ax)); e2 = np.cross(ax, e1); u = np.c_[v @ e1, v @ e2]
        k = np.r_[True, np.linalg.norm(np.diff(u, axis=0), axis=1) > 2e-4]; v, u = v[k], u[k]
        fs = [tuple(t) if np.cross(v[t[1]] - v[t[0]], v[t[2]] - v[t[0]]) @ ax > 0 else tuple(t[::-1]) for t in _tri(u)]
        M.junta(v, fs, PINT, np.tile(ax, (len(v), 1)))
    return M


def parafuso(p, n, r=.0056, mat=ACO, arruela=PLA):
    """Parafuso abaulado com arruela, encostado no ponto p da peça."""
    n = unit(A(n)); u = unit(np.cross(n, A([1., 0, 0])) if abs(n[0]) < .9 else np.cross(n, A([0, 0, 1.]))); v = np.cross(n, u); k = 10
    t = np.linspace(0, 2 * math.pi, k + 1)[:-1]; anel = np.outer(np.cos(t), u) + np.outer(np.sin(t), v)
    prof = [(1.40, .0010, arruela), (1.02, .0012, mat), (.90, .0032, mat), (.42, .0042, arruela), (.36, .0028, arruela)]
    M = perfilado(np.stack([p + anel * r * a + n * h for a, h, _ in prof]), [q[2] for q in prof[1:]], anel + n * .5, fechada=True, vinco=40)
    fim = p + anel * r * .36 + n * .0028; f = tuple(range(k)); f = f if np.cross(fim[1] - fim[0], fim[2] - fim[0]) @ n > 0 else f[::-1]
    return M.junta(fim, [f], arruela, np.tile(n, (k, 1)))


def parafusos(m, xs, linha=-4):
    """Uma fila na aba de trás (linha: posição na seção)."""
    P = secao(A(xs, float), m); q = P[linha]; n = normal(q); return [parafuso(a, b) for a, b in zip(q, n)]


cresce = lambda a, ini, fim, k=2.: np.clip((a - ini) / (fim - ini), 0, 1)**k               # subida contínua até a ponta, sem onda no lábio
recorte = lambda a, ini, fim, h: h * (1 - suave(ini, fim, a))                              # contorna a fechadura no centro da tampa
exec(open(os.path.join(AQUI, 'ducktails_pecas.py'), encoding='utf-8').read())

# ------------------------------------------------------------------------------------------------ conferência: nada dentro da lataria
for nome, M in objetos.items():
    p = M.verts(); f = S.F(p); c = np.vstack([p[q].mean(0) for q in M.f if len(q) < 5]); fc = S.F(c)
    print(f'{nome:34s} {sum(len(q) - 2 for q in M.f):6d} tri  mais fundo na chapa: vértice {f.min() * 1000:6.2f} mm, face {fc.min() * 1000:6.2f} mm em {c[fc.argmin()].round(3)}', p.min(0).round(3), p.max(0).round(3))

# ------------------------------------------------------------------------------------------------ gravação
G_ = open(os.path.join(AQUI, 'gravar.py'), encoding='utf-8').read()
exec(G_[G_.index('def cria('):G_.index('REMOVIDOS')])
for o in [o for o in bpy.data.objects if o.name.startswith('Kit_Ducktail_')]: bpy.data.objects.remove(o)
for nome, M in objetos.items(): cria(nome, 'Body_Kit', M)
args = sys.argv[sys.argv.index('--') + 1:]
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=args[0], compress=True)
if len(args) > 1:
    C = {'__name__': 'comum', '__file__': os.path.join(AQUI, '..', 'importados', 'comum.py')}
    exec(open(C['__file__'], encoding='utf-8').read(), C)
    print('glb', C['exportar'](args[1], ('MESH', 'EMPTY', 'CURVE', 'FONT')))
