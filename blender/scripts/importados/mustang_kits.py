# Body-kits do Mustang GT RTR 2015: peças Kit_* independentes na coleção Body_Kit (o jogo esconde ao carregar e mostra quando a peça
# está instalada; vehicles.config.js -> bodyKit). Desenho estudado em fotos de peças reais do S550 (2015-2017): Roush, Saleen Black
# Label, GT350/GT350R (o estilo copiado pela Anderson Composites), RTR Spec 5, Liberty Walk e Clinched.
#
#   blender -b blender/mustang_rtr.blend --python blender/scripts/importados/mustang_kits.py -- <saída>.blend [<saída>.glb]
# Depois: copiar para blender/mustang_rtr.blend e blender/export/mustang_rtr.glb; npm run optimize:mustang_rtr,
# node tools/build_vehicle_lods.mjs mustang_rtr, npm run embed, npm run build. Rodar de novo só refaz os Kit_*.
# Se o carro for importado de novo (mustang_rtr.py), rodar em seguida.
#
# O encaixe vem da lataria do próprio carro: os contornos são medidos por raios nas chapas originais, a parte de cima dos para-choques
# (faróis, lanternas, grade) é a original recortada, e as peças de baixo começam exatamente nesse corte.
# Referencial do Blender: metros, chão em z = 0, frente em -Y, esquerda do carro em +X.
import bpy, math, os, sys
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import delaunay_2d_cdt
AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(AQUI, '..', 'chevette'))
import superficie as S
from superficie import Malha, perfilado, polilinha, dentro, distancia, suave, spline
K = open(os.path.join(AQUI, '..', 'chevette', 'kit_drift.py'), encoding='utf-8').read()
A = np.array
exec(K[K.index('def unit('):K.index('exec(open(')])       # casca, recuada, simetrica, barra, solido...: as mesmas ferramentas do kit do Chevette

PINT, BRI, FOS = 'Pintura_Mustang_RTR', 'FordM_CarPaint_Trim_PlasticSmoothBlack_Max1', 'FordM_Opaque_PlasticRoughBlack_Max1'
CARB, GRADE, ACO, ESC = 'Carbono_Kit', 'RTR_BM_GrilleB_Max_002', 'FordM_Opaque_NickelSmooth_Max1', 'FordM_Opaque_NickelRough_Max1'
PRATA, LENTE, REFL = 'rim_1', 'Lente_Clara', 'Refletor_Vermelho'
objetos = {}


def guarda(nome, *malhas):
    M = objetos.setdefault('Kit_' + nome, Malha())
    for m in malhas: M.mais(m)


# ------------------------------------------------------------------------------------------------ medidas da lataria
def triangulos(nome):
    """Triângulos do objeto, no carro: posições e normais (n, 3, 3) e material de cada um."""
    o = bpy.data.objects[nome]; me = o.data; me.calc_loop_triangles(); mw = o.matrix_world; mn = mw.to_3x3().inverted().transposed()
    p = A([[(mw @ me.vertices[v].co)[:] for v in t.vertices] for t in me.loop_triangles])
    n = A([[(mn @ me.corner_normals[l].vector).normalized()[:] for l in t.loops] for t in me.loop_triangles])
    return p, n, [me.materials[t.material_index].name for t in me.loop_triangles]


def arvore(*nomes):
    P = np.vstack([triangulos(n)[0] for n in nomes]).reshape(-1, 3)
    return BVHTree.FromPolygons([Vector(p) for p in P], [(i, i + 1, i + 2) for i in range(0, len(P), 3)])


def toca(t, o, d):
    h = t.ray_cast(Vector(o), Vector(d)); return A(h[0]) if h[0] else np.full(3, np.nan)


CHAPAS = ['Para_Choque_Dianteiro', 'Paralama_Esquerdo', 'Porta_Esquerda', 'Carroceria', 'Para_Choque_Traseiro', 'Saias_Laterais']
LATARIA, DIANT, TRAS, CAPO = arvore(*CHAPAS), arvore('Para_Choque_Dianteiro'), arvore('Para_Choque_Traseiro'), arvore('Capo')
TAMPA = arvore('Tampa_Porta_Malas', 'Carroceria')
LABIO = 'Fixo_FordM_CarPaint_Trim_PlasticSmoothBlack_Max1_1'
if bpy.data.objects.get('Labio_Dianteiro'):       # já separado numa rodada anterior: mede o conjunto original
    LAB = arvore(LABIO, 'Labio_Dianteiro')
else: LAB = arvore(LABIO)


class Contorno:
    """Linha do para-choque vista de cima, a partir do centro (s = comprimento; positivo: lado esquerdo), medida na altura z."""
    def __init__(self, sent, pontos, ate):
        p = A(pontos); p = p[~np.isnan(p[:, 0])]; p[0, 0] = 0
        if ate is not None:       # para na boca da caixa de roda (depois dela os raios pegam o avesso da chapa)
            i = int(np.argmax(p[:, 1] * sent <= ate * sent)); i = i or len(p)
            if i < len(p): t = (p[i - 1, 1] - ate) / (p[i - 1, 1] - p[i, 1]); fim_ = p[i - 1] + (p[i] - p[i - 1]) * t if p[i, 0] > .8 and abs(p[i, 1] - p[i - 1, 1]) < .05 else A([p[i - 1, 0], ate]); p = np.vstack([p[:i], [fim_]])
        s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
        fim = s[-1]
        self.sent = sent; self.s = np.linspace(0, fim, 500); self.p = np.c_[np.interp(self.s, s, p[:, 0]), np.interp(self.s, s, p[:, 1])]
        g = unit(np.gradient(self.p, axis=0)); n = np.c_[g[:, 1] * -sent, g[:, 0] * sent]; n = n if n[0, 1] * sent > 0 else -n
        # normais alisadas, com o centro espelhado
        m = 24; e = np.vstack([n[m:0:-1] * (-1, 1), n, np.repeat(n[-1:], m, 0)]); q = np.hanning(2 * m + 1); q /= q.sum()
        self.n = unit(np.stack([np.convolve(e[:, i], q, 'valid') for i in (0, 1)], 1)); self.fim = fim

    __call__ = Volta.__call__

    def s_do_y(self, y): return float(np.interp(-y * self.sent, -self.p[:, 1] * self.sent, self.s))
    def s_do_x(self, x): k = int(np.argmax(self.p[:, 0])) + 1; return np.interp(x, self.p[:k, 0], self.s[:k])


def volta_de(arv, sent, z, cy, graus=100):
    L = []
    for a in np.radians(np.arange(0, graus, .5)):
        d = A([math.sin(a), sent * math.cos(a), 0]); L.append(toca(arv, A([0, cy, z]) + d * 3, -d)[:2])
    return L


# contornos: corte de cima (onde a peça nova começa) e pé do para-choque, na frente e atrás
ZF, PF, ZT, PT = .462, .238, .500, .250
FY, TY, EZ = -1.452, 1.266, .355            # centros das rodas
TF = Contorno(-1, volta_de(DIANT, -1, ZF, -1.6), -1.835)
pe = A(volta_de(LAB, -1, PF, -1.6, 76)); pe = pe[~np.isnan(pe[:, 0])]; pe = pe[pe[:, 1] < -1.92]
BF = Contorno(-1, np.vstack([pe, [[.889, -1.835]]]), -1.835)
TT = Contorno(1, volta_de(TRAS, 1, ZT, 1.35, 110), 1.665)
P_, N_ = TT(TT.s); rec = .040 + .006 * suave(.5, .8, np.abs(P_[:, 0]))
BT = Contorno(1, P_ - N_ * rec[:, None], None)


def fachada(topo, base, z1, z0, inclina, desloca=lambda s, z: 0 * s, curva=1.0, nt=None):
    """Superfície f(s, z) entre os dois contornos: s é medido no de cima; desloca(|s|, z): relevo da peça para fora."""
    def ponto(q):
        s, z = q[:, 0], q[:, 1]; a = s / topo.fim; t = (z1 - z) / (z1 - z0); w = np.clip(t, 0, None)**curva * np.sign(t).clip(0)
        P, N = topo(s); B, _ = base(a * base.fim)
        d = desloca(np.abs(s), z) + inclina(np.abs(s)) * (z - z1) * np.clip(1 - t, 0, 1)**2
        return np.c_[P + (B - P) * w[:, None] + N * d[:, None], z], N
    def f(q):
        q = np.asarray(q, float); P, N = ponto(q); h = 2e-3
        a = ponto(q + (h, 0))[0] - ponto(q - (h, 0))[0]; b = ponto(q + (0, h))[0] - ponto(q - (0, h))[0]
        n = unit(np.cross(a, b)); k = np.sign((n[:, :2] * N).sum(1)); k[k == 0] = 1
        n = n * k[:, None]
        if nt:       # junto do corte, a mesma normal da chapa original: o reflexo passa de uma para a outra sem linha
            w = suave(z1 - .030, z1 - .001, q[:, 1])[:, None]; m = nt(np.abs(q[:, 0])) * np.c_[np.where(q[:, 0] < 0, -1, 1), np.ones(len(q)), np.ones(len(q))]; n = unit(n * (1 - w) + m * w)
        return P, n, np.c_[-N, 0 * N[:, 0]]
    return f


def inclinacao(arv, volta, sent, z):
    """Quanto a chapa original avança por metro de altura logo acima do corte."""
    ss = np.linspace(0, volta.fim * .985, 40); P, N = volta(ss); r = []
    for p, n in zip(P, N):
        d = -np.r_[n, 0]; a, b = (toca(arv, np.r_[p + n * .5, h], d) for h in (z + .002, z + .022)); r.append(((b - a)[:2] @ n) / .02)
    r = np.nan_to_num(np.clip(r, -1.2, 1.2)); r = np.convolve(np.pad(r, 2, 'edge'), np.ones(5) / 5, 'valid')
    return lambda s: np.interp(s, ss, r)


def normais_do_corte(nome, volta, z):
    """Normal da chapa original ao longo do corte, pela distância s ao centro."""
    M = recorta(nome, z); v = M.verts(); n = A(M.n); d = np.abs(v[:, 2] - z) < 1e-6; v, n = v[d], n[d]; d = v[:, 0] >= -1e-6; v, n = v[d], n[d]
    e = np.linalg.norm(volta.p[None] - v[:, None, :2], axis=2); i = e.argmin(1); ok = (e.min(1) < .004) & ((n[:, :2] * volta.n[i]).sum(1) > .3); s, n = volta.s[i][ok], n[ok]
    o = np.argsort(s); s, n = s[o], n[o]; ss = np.linspace(0, volta.fim, 80); w = np.exp(-((ss[:, None] - s) / .015)**2) + 1e-9 * np.exp(-np.abs(ss[:, None] - s) / .05); r = unit(w @ n)
    return lambda q: unit(np.c_[np.interp(q, ss, r[:, 0]), np.interp(q, ss, r[:, 1]), np.interp(q, ss, r[:, 2])])


INC_F, INC_T = inclinacao(DIANT, TF, -1, ZF), inclinacao(TRAS, TT, 1, ZT)
sx = lambda volta, pts: A([[float(volta.s_do_x(p[0])), *p[1:]] for p in pts], dtype=object).tolist()      # (x, z, raio) -> (s, z, raio)


def recorta(nome, z, acima=True):
    """Parte do objeto acima (ou abaixo) do plano z, com as normais originais."""
    p, n, m = triangulos(nome); M = Malha(); k = 1 if acima else -1
    for P, N, mat in zip(p, n, m):
        h = (P[:, 2] - z) * k; v = []
        if (h <= 0).all(): continue
        for i in range(3):
            j = (i + 1) % 3
            if h[i] >= 0: v.append((P[i], N[i]))
            if h[i] * h[j] < 0: t = h[i] / (h[i] - h[j]); v.append((P[i] + (P[j] - P[i]) * t, unit(N[i] + (N[j] - N[i]) * t)))
        if len(v) > 2: M.junta([a for a, _ in v], [tuple(range(len(v)))], mat, [b for _, b in v])
    return M


NOR_F, NOR_T = normais_do_corte('Para_Choque_Dianteiro', TF, ZF), normais_do_corte('Para_Choque_Traseiro', TT, ZT)


def borracha(q, e):
    """Contorno fechado afastado de e metros para fora."""
    c = np.asarray(q, float); a = np.sum(c[:, 0] * np.roll(c[:, 1], -1) - np.roll(c[:, 0], -1) * c[:, 1]); c = c if a > 0 else c[::-1]
    d = unit(np.roll(c, -1, 0) - c); n = np.c_[d[:, 1], -d[:, 0]]; m = n + np.roll(n, 1, 0); return c + m / np.maximum((m * n).sum(1, keepdims=True), .5) * e


def denso(c, passo=.03):
    """Mais pontos nas retas longas: a borda acompanha a curva do para-choque."""
    c = np.asarray(c, float); out = []
    for a, b in zip(c, np.roll(c, -1, 0)): n = max(int(np.linalg.norm(b - a) / passo), 1); out += [a + (b - a) * i / n for i in range(n)]
    return A(out)


def lado2(c): return [denso(c), denso(espelha2(c))]


def tubo(c, r0, r1, y0, y1, mat, n=20, fundo=None):
    """Ponteira/lente redonda ao longo de Y: parede de fora, aro e parede de dentro até `fundo`."""
    a = np.linspace(0, 2 * math.pi, n, endpoint=False); o = np.c_[np.cos(a), 0 * a, np.sin(a)]; cc = A([c[0], 0, c[1]])
    R = [(r0, y0), (r0, y1), (r1, y1 - math.copysign(.002, y1 - y0)), (r1, y0 if fundo is None else fundo)]
    M = Malha()
    for (ra, ya), (rb, yb), k in zip(R[:-1], R[1:], (1, 0, -1)):
        va, vb = cc + o * ra + (0, ya, 0), cc + o * rb + (0, yb, 0); nn = o * k if k else np.tile(A([0, math.copysign(1, y1 - y0), 0]), (n, 1))
        for i in range(n):
            j = (i + 1) % n; v = A([va[i], va[j], vb[j], vb[i]]); q = (0, 1, 2, 3); w = A([nn[i], nn[j], nn[j], nn[i]])
            M.junta(v, [q if np.cross(v[1] - v[0], v[3] - v[0]) @ w[0] > 0 else q[::-1]], mat, w)
    return M


def disco(c, r, y, sent, mat, n=20, bojo=.006):
    a = np.linspace(0, 2 * math.pi, n, endpoint=False); v = np.c_[c[0] + r * np.cos(a), np.full(n, y), c[1] + r * np.sin(a)]; v = np.vstack([v, [[c[0], y + sent * bojo, c[1]]]])
    nn = np.vstack([unit(np.c_[np.cos(a) * .35, np.full(n, sent), np.sin(a) * .35]), [[0, sent, 0]]]); f = [(i, (i + 1) % n, n) for i in range(n)]
    if np.cross(v[1] - v[0], v[n] - v[0])[1] * sent < 0: f = [q[::-1] for q in f]
    return Malha().junta(v, f, mat, nn)


def parafuso(p, n, r=.008, mat=ESC):
    """Cabeça sextavada baixa apontando para n."""
    n = unit(A(n, float)); u = unit(np.cross(n, (0, .3, 1))); w = np.cross(n, u); a = np.arange(6) * math.pi / 3
    d = np.outer(np.cos(a), u) + np.outer(np.sin(a), w); b = p + d * r; t = p + d * r * .8 + n * r * .55; M = Malha()
    for i in range(6): j = (i + 1) % 6; M.junta([b[i], b[j], t[j], t[i]], [(0, 1, 2, 3)], mat, np.tile(unit(d[i] + d[j] + n * .6), (4, 1)))
    return M.junta(t, [tuple(range(6))], mat, np.tile(n, (6, 1)))


exec(open(os.path.join(AQUI, 'mustang_kits_pecas.py'), encoding='utf-8').read())


# ------------------------------------------------------------------------------------------------ peças do carro separadas em duas
# o lábio original vinha numa malha só com a moldura das entradas de ar: separado, dá para trocar o splitter sem mexer no para-choque
def grava(nome, M, colecao):
    velho = bpy.data.objects.get(nome); cols = list(velho.users_collection) if velho else [bpy.data.collections.get(colecao) or bpy.context.scene.collection]
    if velho: bpy.data.objects.remove(velho)
    v = M.verts(); me = bpy.data.meshes.new(nome); me.from_pydata(v.tolist(), [], M.f)
    mats = sorted(set(M.m), key=lambda m: (m != PINT, m))
    for m in mats: me.materials.append(bpy.data.materials[m])
    me.polygons.foreach_set('material_index', [mats.index(m) for m in M.m]); me.polygons.foreach_set('use_smooth', [True] * len(M.f))
    me.update(); n = unit(A(M.n))
    # UV de caixa: a trama do carbono e a tela da grade têm tamanho real em qualquer peça (e a junção de malhas do jogo exige UV em todas)
    uv = me.uv_layers.new(name='UVMap').data; k = 0
    for q, m in zip(M.f, M.m):
        p = v[q]; e = int(np.argmax(np.abs(n[k:k + len(q)].sum(0)) * (1, 1, 2.6))); a, b = [(1, 2), (0, 2), (0, 1)][e]; esc = 58.0 if m == GRADE else 1 / .048
        for i in range(len(q)): uv[k + i].uv = p[i, [a, b]] * esc if m in (GRADE, CARB) else (0, 0)        # sem textura: UV igual, vértices compartilhados
        k += len(q)
    me.normals_split_custom_set(n.tolist())
    o = bpy.data.objects.new(nome, me)
    for c in cols: c.objects.link(o)
    return o


if 'Body_Kit' not in bpy.data.collections: bpy.context.scene.collection.children.link(bpy.data.collections.new('Body_Kit'))
if not bpy.data.objects.get('Labio_Dianteiro'):
    for i, nome in enumerate((LABIO, 'Fixo_FordM_Opaque_PlasticRoughBlack_Max1_9', 'Fixo_FordM_Chassis_Max1_6')):
        cima, baixo = recorta(nome, PF), recorta(nome, PF, False)
        if i == 0:        # aba para dentro no corte: com outro para-choque não se vê o lábio oco
            s = np.linspace(-BF.fim, BF.fim, 61); P, N = BF(s); z = np.full(61, PF - .0004)
            baixo.junta(np.vstack([np.c_[P, z], np.c_[P - N * .07, z]]), [(j, j + 1, j + 62, j + 61) if (P[j + 1] - P[j])[0] * N[j][1] < 0 else (j + 61, j + 62, j + 1, j) for j in range(60)], BRI, np.tile(A([0, 0, 1.]), (122, 1)))
        col = bpy.data.objects[nome].users_collection[0].name
        grava(nome, cima, col); grava('Labio_Dianteiro' + ('', '_Fundo', '_Suporte')[i], baixo, col)
# os faróis de neblina vinham na mesma malha dos piscas: cada para-choque novo tem os seus
if not bpy.data.objects.get('Neblina_Dianteira'):
    import bmesh
    for origem, novo in (('Seta_Dianteira', 'Neblina_Dianteira'), ('Fixo_Luzes_Carcaca_7', 'Neblina_Dianteira_Fundo')):
        o = bpy.data.objects[origem]; c = o.copy(); c.data = o.data.copy(); c.name = novo; o.users_collection[0].objects.link(c)
        for ob, baixo in ((o, False), (c, True)):
            bm = bmesh.new(); bm.from_mesh(ob.data); resta = set(bm.faces); fora = []
            while resta:
                f = resta.pop(); ilha, pilha = [f], [f]
                while pilha:
                    for e in pilha.pop().edges:
                        for g in e.link_faces:
                            if g in resta: resta.remove(g); ilha.append(g); pilha.append(g)
                if ((ob.matrix_world @ sum((g.calc_center_median() for g in ilha), Vector()) / len(ilha)).z < .385) != baixo: fora += ilha
            bmesh.ops.delete(bm, geom=fora, context='FACES'); bm.to_mesh(ob.data); bm.free()
        print(origem, len(o.data.polygons), novo, len(c.data.polygons))

# ------------------------------------------------------------------------------------------------ carbono
im = bpy.data.images.get('Carbono_Trama') or bpy.data.images.new('Carbono_Trama', 128, 128)
n = 128; g = np.arange(n); u, v = np.meshgrid(g, g); fio = 16; cu, cv = u // fio, v // fio; trama = (cu + cv) % 4 < 2          # sarja 2x2
arco = np.where(trama, np.abs((v % fio) - 7.5), np.abs((u % fio) - 7.5)) / 8; longo = np.where(trama, np.sin(u * 2.1) * .5, np.sin(v * 2.1) * .5)
b = np.where(trama, .235, .105) * (1 - .55 * arco**2) + longo * .012
px = np.ones((n, n, 4)); px[..., 0] = b * .97; px[..., 1] = b; px[..., 2] = b * 1.04; im.pixels = px.ravel().tolist(); im.file_format = 'PNG'; im.pack()
mat = bpy.data.materials.get(CARB) or bpy.data.materials.new(CARB); mat.use_nodes = True; nt = mat.node_tree
bs = next(x for x in nt.nodes if x.type == 'BSDF_PRINCIPLED'); tx = next((x for x in nt.nodes if x.type == 'TEX_IMAGE'), None) or nt.nodes.new('ShaderNodeTexImage')
tx.image = im; nt.links.new(tx.outputs[0], bs.inputs['Base Color']); bs.inputs['Metallic'].default_value = .35; bs.inputs['Roughness'].default_value = .22

# ------------------------------------------------------------------------------------------------ gravação
for o in [o for o in bpy.data.objects if o.name.startswith('Kit_')]: bpy.data.objects.remove(o)
for nome, M in objetos.items():
    o = grava(nome, M, 'Body_Kit'); p = M.verts()
    print(f'{nome:44s} {sum(len(f) - 2 for f in M.f):6d} tri', p.min(0).round(3), p.max(0).round(3))
args = sys.argv[sys.argv.index('--') + 1:]
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=args[0], compress=True)
if len(args) > 1:
    C = {'__name__': 'comum', '__file__': os.path.join(AQUI, 'comum.py')}
    exec(open(C['__file__'], encoding='utf-8').read(), C)
    print('glb', C['exportar'](args[1], ('MESH', 'EMPTY', 'CURVE', 'FONT')))
