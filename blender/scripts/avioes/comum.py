"""
Peças comuns dos aviões do jogo, construídas por script (sem modelo de terceiros).

Tudo é descrito no referencial do JOGO: x para a esquerda do piloto, y para cima, z para a frente, metros; y = 0 é o chão
com o avião nivelado. `B()` converte para o Blender (x, -z, y) e o exportador glTF desfaz a conversão.

Peças que se mexem são objetos com a origem na articulação e o eixo X local na dobradiça (o jogo gira rotation.x);
hélices e turbinas giram em rotation.z.
"""
import math
import sys
import bpy
import bmesh
from mathutils import Matrix, Vector

MATERIAIS = {   # cor linear, metal, aspereza, alfa
    'Pintura': ((.8, .8, .78), .1, .32, 1), 'Faixa': ((.02, .03, .05), .1, .35, 1), 'Branco': ((.82, .82, .8), .05, .35, 1),
    'Vidro': ((.05, .07, .08), .2, .05, .28), 'VidroEscuro': ((.012, .015, .02), .4, .06, 1), 'Metal': ((.62, .63, .65), .95, .28, 1),
    'MetalEscuro': ((.09, .09, .1), .7, .45, 1), 'Borracha': ((.015, .015, .016), 0, .85, 1), 'Preto': ((.02, .02, .022), .1, .6, 1),
    'Forro': ((.32, .3, .27), 0, .9, 1), 'Banco': ((.16, .1, .07), 0, .6, 1), 'Painel': ((.035, .036, .04), .1, .7, 1),
    'Tela': ((.02, .05, .08), 0, .3, 1), 'LuzVermelha': ((.8, .02, .02), 0, .3, 1), 'LuzVerde': ((.02, .7, .1), 0, .3, 1),
    'Ventoinha': ((.5, .51, .53), .9, .35, 1), 'Traco': ((.03, .03, .035), .1, .6, 1),
    'LuzBranca': ((.95, .95, .9), 0, .3, 1),
}


def B(p):
    return Vector((p[0], -p[2], p[1]))


def limpar():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def material(nome):
    m = bpy.data.materials.get(nome)
    if m:
        return m
    cor, metal, asp, alfa = MATERIAIS[nome]
    m = bpy.data.materials.new(nome)
    m.use_nodes = True
    n = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    n.inputs['Base Color'].default_value = (*cor, 1)
    n.inputs['Metallic'].default_value = metal
    n.inputs['Roughness'].default_value = asp
    n.inputs['Alpha'].default_value = alfa
    if alfa < 1:
        try:
            m.surface_render_method = 'BLENDED'
        except (AttributeError, TypeError):
            pass
    m.use_backface_culling = alfa == 1 and nome not in ('Ventoinha', 'Traco')
    return m


def pchip(xs, ys, x):
    """Interpolação cúbica monótona (não passa do valor dos pontos): perfis sem ondulação."""
    n = len(xs)
    if x <= xs[0]:
        return ys[0]
    if x >= xs[-1]:
        return ys[-1]
    h = [xs[i + 1] - xs[i] for i in range(n - 1)]
    d = [(ys[i + 1] - ys[i]) / h[i] for i in range(n - 1)]
    m = [0.0] * n
    m[0], m[-1] = d[0], d[-1]
    for i in range(1, n - 1):
        if d[i - 1] * d[i] > 0:
            w1, w2 = 2 * h[i] + h[i - 1], h[i] + 2 * h[i - 1]
            m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i])
    i = max(k for k in range(n - 1) if xs[k] <= x)
    t = (x - xs[i]) / h[i]
    return ((1 + 2 * t) * (1 - t) ** 2 * ys[i] + t * (1 - t) ** 2 * h[i] * m[i] + t * t * (3 - 2 * t) * ys[i + 1] + t * t * (t - 1) * h[i] * m[i + 1])


class Malha:
    """Acumula vértices (referencial do jogo) e faces com material; vira um objeto no fim."""

    def __init__(self):
        self.v, self.f, self.mat, self.uv, self.duras = [], [], [], {}, set()

    def ponto(self, x, y, z):
        self.v.append((x, y, z))
        return len(self.v) - 1

    def face(self, idx, mat, uv=None):
        if len(set(idx)) < 3:
            return
        self.f.append(tuple(idx))
        self.mat.append(mat)
        if uv:
            self.uv[len(self.f) - 1] = uv

    def tiras(self, aneis, mat, fechado=True, inverter=False):
        """Liga anéis de mesmo número de pontos. mat: nome ou função(i, j)."""
        for i in range(len(aneis) - 1):
            a, b = aneis[i], aneis[i + 1]
            n = len(a)
            for j in range(n if fechado else n - 1):
                k = (j + 1) % n
                q = (a[j], a[k], b[k], b[j])
                self.face(q[::-1] if inverter else q, mat(i, j) if callable(mat) else mat)

    def tampa(self, anel, mat, inverter=False):
        self.face(anel[::-1] if inverter else anel, mat)

    def caixa(self, c, t, mat, rot=None, bisel=0.0):
        """Caixa de centro c e medidas t; rot: Matrix 3x3 no referencial do jogo."""
        r = rot or Matrix.Identity(3)
        k = []
        for sx in (-1, 1):
            for sy in (-1, 1):
                for sz in (-1, 1):
                    p = r @ Vector((sx * t[0] / 2, sy * t[1] / 2, sz * t[2] / 2))
                    k.append(self.ponto(c[0] + p.x, c[1] + p.y, c[2] + p.z))
        for q in ((0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)):
            self.face([k[i] for i in q], mat)

    def tubo(self, a, b, ra, rb, mat, n=12, tampas=True, chato=1.0, eixo=None):
        """Tronco de cone de a até b; chato achata a seção na direção `eixo` (perfil aerodinâmico de montante)."""
        a, b = Vector(a), Vector(b)
        w = (b - a).normalized()
        u = Vector(eixo) if eixo else (Vector((0, 1, 0)) if abs(w.y) < .9 else Vector((1, 0, 0)))
        u = (u - w * u.dot(w)).normalized()
        v = w.cross(u)
        an = []
        for p, r in ((a, ra), (b, rb)):
            an.append([self.ponto(*(p + u * (math.cos(t) * r) + v * (math.sin(t) * r * chato))) for t in (2 * math.pi * i / n for i in range(n))])
        self.tiras(an, mat, inverter=True)
        if tampas:
            self.tampa(an[0], mat)
            self.tampa(an[1], mat, True)

    def torno(self, perfil, mat, centro=(0, 0, 0), eixo='z', n=32):
        """Sólido de revolução: perfil [(ao longo do eixo, raio)]; mat pode ser função(i, j)."""
        # sólido fechado no eixo: percorrido de trás para a frente, para as faces saírem viradas para fora
        if perfil[0][1] < .01 and perfil[-1][1] < .01 and sum((b[0] - a[0]) * (a[1] + b[1]) for a, b in zip(perfil, perfil[1:])) > 0:
            perfil = perfil[::-1]
        an = []
        for s, r in perfil:
            q = []
            for i in range(n):
                t = 2 * math.pi * i / n
                c, d = math.cos(t) * r, math.sin(t) * r
                p = {'z': (c, d, s), 'x': (s, c, d), 'y': (d, s, c)}[eixo]
                q.append(self.ponto(centro[0] + p[0], centro[1] + p[1], centro[2] + p[2]))
            an.append(q)
        self.tiras(an, mat, inverter=True)
        return an

    def espelhar(self):
        """Acrescenta a cópia espelhada em x (lado direito)."""
        n, nf = len(self.v), len(self.f)
        self.v += [(-x, y, z) for x, y, z in self.v]
        for i in range(nf):
            uv = self.uv.get(i)
            self.face([n + k for k in reversed(self.f[i])], self.mat[i], list(reversed(uv)) if uv else None)

    def objeto(self, nome, pai=None, origem=(0, 0, 0), base=None, angulo=38, soldar=1e-4, bisel=None):
        """
        base: eixos locais (x, y, z do jogo) da peça articulada. A malha continua onde foi descrita: só a origem e o
        giro do objeto mudam.
        """
        ex, ey, ez = (Vector(e).normalized() for e in base) if base else (Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1)))
        o = Vector(origem)
        me = bpy.data.meshes.new(nome)
        loc = [Vector(p) - o for p in self.v]
        me.from_pydata([B((p.dot(ex), p.dot(ey), p.dot(ez))) for p in loc], [], self.f)
        nomes = []
        for m in self.mat:
            if m not in nomes:
                nomes.append(m)
        for m in nomes:
            me.materials.append(material(m))
        for p, m in zip(me.polygons, self.mat):
            p.material_index = nomes.index(m)
        lay = me.uv_layers.new(name='UVMap')
        for i, uv in self.uv.items():
            for k, li in enumerate(me.polygons[i].loop_indices):
                lay.data[li].uv = uv[k]
        me.update()
        ob = bpy.data.objects.new(nome, me)
        bpy.context.scene.collection.objects.link(ob)
        bm = bmesh.new()
        bm.from_mesh(me)
        if soldar:
            bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=soldar)
        # partes fechadas: faces sempre para fora, sem depender da ordem em que foram descritas
        vistos = set()
        for f0 in bm.faces:
            if f0 in vistos:
                continue
            ilha, pilha, fechada = [], [f0], True
            vistos.add(f0)
            while pilha:
                f = pilha.pop()
                ilha.append(f)
                for e in f.edges:
                    fechada = fechada and len(e.link_faces) == 2
                    for g in e.link_faces:
                        if g not in vistos:
                            vistos.add(g)
                            pilha.append(g)
            if fechada:
                bmesh.ops.recalc_face_normals(bm, faces=ilha)
        if bisel:
            arestas = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(50)]
            bmesh.ops.bevel(bm, geom=arestas, offset=bisel, segments=2, affect='EDGES', profile=.5)
        for f in bm.faces:
            f.smooth = True
        for e in bm.edges:
            e.smooth = not (len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(angulo))
        bm.to_mesh(me)
        bm.free()
        R = Matrix((B(ex), B((-ez.x, -ez.y, -ez.z)), B(ey))).transposed()
        posicionar(ob, Matrix.Translation(B(origem)) @ R.to_4x4(), pai)
        return ob


def posicionar(ob, mundo, pai=None):
    if pai:
        ob.parent = pai
        ob.matrix_parent_inverse = Matrix.Identity(4)
        ob.matrix_basis = mundo_de(pai).inverted() @ mundo
    else:
        ob.matrix_basis = mundo
    ob['_m'] = [list(l) for l in mundo]


def mundo_de(ob):
    return Matrix([list(l) for l in ob['_m']])


def vazio(nome, p=(0, 0, 0), pai=None):
    ob = bpy.data.objects.new(nome, None)
    bpy.context.scene.collection.objects.link(ob)
    posicionar(ob, Matrix.Translation(B(p)), pai)
    return ob


# ---------------------------------------------------------------------- fuselagem
def fuselagem(estacoes, n=44, m=90, mat='Pintura', zs=()):
    """
    estacoes: [(z, meia largura, y do topo, y de baixo, y da maior largura, expoente de cima, expoente de baixo)] da frente para
    trás ou o contrário. Devolve (Malha, funções de perfil).
    """
    E = sorted(estacoes)
    zz = [e[0] for e in E]
    cols = [[e[k] for e in E] for k in range(1, 7)]
    P = lambda z: [pchip(zz, c, z) for c in cols]
    # estações mais juntas nas pontas, onde a forma muda depressa
    todos = sorted({round(zz[0] + (zz[-1] - zz[0]) * (i / m), 4) for i in range(m + 1)} | set(zz) | set(zs))
    M = Malha()
    an = []
    for z in todos:
        w, yt, yb, ym, eu, ed = P(z)
        r = []
        for j in range(n):
            t = 2 * math.pi * j / n
            c, s = math.cos(t), math.sin(t)
            e = eu if s >= 0 else ed
            x = w * math.copysign(abs(c) ** (2 / e), c)
            y = ym + ((yt - ym) if s >= 0 else (ym - yb)) * math.copysign(abs(s) ** (2 / e), s)
            r.append(M.ponto(x, y, z))
        an.append(r)
    M.tiras(an, mat, inverter=True)
    M.tampa(an[0], mat)
    M.tampa(an[-1], mat, True)
    M.aneis = an
    return M, P


def meia_largura(P, z, y):
    """x da lateral da fuselagem na altura y."""
    w, yt, yb, ym, eu, ed = P(z)
    e, h = (eu, yt - ym) if y >= ym else (ed, ym - yb)
    q = min(1, abs(y - ym) / max(h, 1e-6))
    return w * max(0, 1 - q ** e) ** (1 / e)


def altura_topo(P, z, x):
    w, yt, yb, ym, eu, ed = P(z)
    q = min(1, abs(x) / max(w, 1e-6))
    return ym + (yt - ym) * max(0, 1 - q ** eu) ** (1 / eu)


def recortar(ob, poligonos, eixos, mat, filtro=lambda c: True, cortes=()):
    """
    Janelas: corta a malha pelos lados de cada polígono convexo, visto em projeção (eixos: dois de 'x', 'y', 'z' do jogo), e dá o
    material às faces de dentro. Os planos só cortam as faces que tocam a caixa do polígono. cortes: [(eixo, valor)] limitam o filtro com uma
    aresta reta (sem elas o limite seguiria as faces, em dentes).
    """
    me = ob.data
    if mat not in me.materials:
        me.materials.append(material(mat))
    mi = me.materials.find(mat)
    bm = bmesh.new()
    bm.from_mesh(me)
    jogo = lambda co: {'x': co.x, 'y': co.z, 'z': -co.y}
    e0, e1 = eixos
    para = {'x': Vector((1, 0, 0)), 'y': Vector((0, 0, 1)), 'z': Vector((0, -1, 0))}
    for eixo, valor in cortes:
        a0, a1 = min(p[0] for pol in poligonos for p in pol), max(p[0] for pol in poligonos for p in pol)
        fs = [f for f in bm.faces if a0 - .1 < jogo(f.calc_center_median())[e0] < a1 + .1]
        bmesh.ops.bisect_plane(bm, geom=fs + list({e for f in fs for e in f.edges}) + list({v for f in fs for v in f.verts}), plane_co=para[eixo] * valor, plane_no=para[eixo], dist=1e-5)
    for pol in poligonos:
        area = sum(pol[i][0] * pol[(i + 1) % len(pol)][1] - pol[(i + 1) % len(pol)][0] * pol[i][1] for i in range(len(pol)))
        if area < 0:
            pol = pol[::-1]
        a0, a1 = min(p[0] for p in pol), max(p[0] for p in pol)
        b0, b1 = min(p[1] for p in pol), max(p[1] for p in pol)

        def toca(f):
            c = f.calc_center_median()
            if not filtro(jogo(c)):
                return False
            q = [jogo(v.co) for v in f.verts]
            return max(p[e0] for p in q) >= a0 and min(p[e0] for p in q) <= a1 and max(p[e1] for p in q) >= b0 and min(p[e1] for p in q) <= b1
        for i in range(len(pol)):
            p, q = pol[i], pol[(i + 1) % len(pol)]
            d = (q[0] - p[0], q[1] - p[1])
            normal = para[e0] * d[1] - para[e1] * d[0]
            fs = [f for f in bm.faces if toca(f)]
            geo = fs + list({e for f in fs for e in f.edges}) + list({v for f in fs for v in f.verts})
            bmesh.ops.bisect_plane(bm, geom=geo, plane_co=para[e0] * p[0] + para[e1] * p[1], plane_no=normal, dist=1e-5)
        for f in bm.faces:
            c = jogo(f.calc_center_median())
            if not filtro(c):
                continue
            if all((pol[(i + 1) % len(pol)][0] - pol[i][0]) * (c[e1] - pol[i][1]) - (pol[(i + 1) % len(pol)][1] - pol[i][1]) * (c[e0] - pol[i][0]) > 0 for i in range(len(pol))):
                f.material_index = mi
    for f in bm.faces:
        f.smooth = True
    bm.to_mesh(me)
    bm.free()


def arredondado(cx, cy, w, h, r, n=4):
    """Retângulo de cantos redondos (janelas de cabine)."""
    out = []
    for qx, qy, a0 in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        for i in range(n + 1):
            a = math.radians(a0 + 90 * i / n)
            out.append((cx + qx * (w / 2 - r) + math.cos(a) * r, cy + qy * (h / 2 - r) + math.sin(a) * r))
    return out


def forro(ob, nome, z0, z1, pai, esp=.035, mat='Forro', y0=-9):
    """Revestimento interno da cabine: cópia da casca para dentro, sem os vidros, virada para dentro."""
    novo = ob.copy()
    novo.data = ob.data.copy()
    novo.name = novo.data.name = nome
    bpy.context.scene.collection.objects.link(novo)
    me = novo.data
    vidro = {i for i, m in enumerate(me.materials) if m.name.startswith('Vidro')}
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index in vidro or not (z0 < -f.calc_center_median().y < z1) or f.calc_center_median().z < y0], context='FACES')
    bm.normal_update()
    for v in bm.verts:
        v.co -= v.normal * esp
    bmesh.ops.reverse_faces(bm, faces=bm.faces)
    for f in bm.faces:
        f.material_index = 0
    bm.to_mesh(me)
    bm.free()
    me.materials.clear()
    me.materials.append(material(mat))
    novo.parent = pai
    novo['_m'] = ob['_m']
    return novo


# ---------------------------------------------------------------------- asas
def perfil_naca(t, camber=.02, pos=.4, n=14):
    """Pontos do perfil do bordo de fuga, por cima até o de ataque e de volta por baixo: [(x/c, y/c)]."""
    def y(x):
        esp = 5 * t * (.2969 * math.sqrt(x) - .126 * x - .3516 * x ** 2 + .2843 * x ** 3 - .1036 * x ** 4)
        yc = camber / pos ** 2 * (2 * pos * x - x * x) if x < pos else camber / (1 - pos) ** 2 * (1 - 2 * pos + 2 * pos * x - x * x)
        return yc + esp, yc - esp
    xs = [.5 * (1 - math.cos(math.pi * i / n)) for i in range(n + 1)]
    return y, xs


def asa(nome, secoes, pai, comandos=(), dobradica=.74, mat='Pintura', lado=1, espelho=None, ponta=True, vertical=False, camber=.02, faixa=None, n=13):
    """
    Meia asa (ou empenagem). secoes: [(envergadura s, z do bordo de ataque, y, corda, espessura relativa, torção em graus)], s crescente.
    comandos: [(nome, s0, s1)] viram objetos articulados na dobradiça. vertical: deriva (s é a altura, y vira x).
    faixa: função(s) -> material (pontas pintadas).
    """
    S = [e[0] for e in secoes]
    I = lambda s: [pchip(S, [e[k] for e in secoes], s) if len(S) > 2 else secoes[0][k] + (secoes[1][k] - secoes[0][k]) * (s - S[0]) / (S[1] - S[0]) for k in range(1, 6)]
    lin = lambda s: I(s)
    if len(S) > 2:                                       # trechos retos entre as seções (asa de verdade é reta por painéis)
        def lin(s):
            i = max(0, min(len(S) - 2, max([k for k in range(len(S)) if S[k] <= s + 1e-9] or [0])))
            t = (s - S[i]) / (S[i + 1] - S[i])
            return [secoes[i][k] + (secoes[i + 1][k] - secoes[i][k]) * t for k in range(1, 6)]
    FOLGA = .008
    cortes = set(S)
    for _, a, b in comandos:
        cortes |= {a, b}
    for a, b in zip(sorted(cortes), sorted(cortes)[1:]):
        for k in range(1, max(1, int((b - a) / .9)) + 1):
            cortes = cortes | {a + (b - a) * k / (max(1, int((b - a) / .9)) + 1)}
    cortes = sorted(cortes)

    def ponto(s, xc, yc_t):
        z0, y0, c, _, tor = lin(s)
        a = math.radians(tor)
        dx, dy = (xc - .25) * c, yc_t * c
        z, y = z0 - .25 * c - (dx * math.cos(a) + dy * math.sin(a) * -1), y0 + dy * math.cos(a) - dx * math.sin(a)
        return (y, s, z) if vertical else (lado * s, y, z)

    def contorno(s, x0, x1):
        """Anel do perfil entre x0 e x1 (fração da corda)."""
        esp = lin(s)[3]
        f, xs = perfil_naca(esp, 0 if vertical else camber, n=n)
        q = [x0] + [x for x in xs if x0 + 1e-3 < x < x1 - 1e-3] + [x1]
        cima, baixo = [ponto(s, x, f(x)[0]) for x in reversed(q)], [ponto(s, x, f(x)[1]) for x in q]
        return cima + (baixo[1:] if x0 <= 0 else baixo)

    inv = (lado > 0) != vertical
    dentro = lambda s: next((c for c in comandos if c[1] - 1e-6 <= s <= c[2] + 1e-6), None)
    corpo = Malha()
    for a, b in zip(cortes, cortes[1:]):
        c = dentro((a + b) / 2)
        x1 = dobradica if c else 1
        an = [[corpo.ponto(*p) for p in contorno(s, 0, x1)] for s in (a, b)]
        m = faixa((a + b) / 2) if faixa else mat
        corpo.tiras(an, m, inverter=inv)
        # paredes na dobradiça e nas mudanças de trecho
        for k, s in ((0, a), (1, b)):
            viz = dentro(s - 1e-3) if k == 0 else dentro(s + 1e-3)
            if s in (S[0], S[-1]) or viz != c:
                corpo.tampa(an[k], m, inv if k == 0 else not inv)
    if ponta:                                             # ponta arredondada
        s = S[-1]
        base = contorno(s, 0, 1)
        z0, y0, c, esp, _ = lin(s)
        an = [[corpo.ponto(*p) for p in base]]
        meio = len(base) // 2
        for k in (.5, .85, 1):
            r, d = math.sqrt(max(0, 1 - k * k)), esp * c * .5 * k
            q = []
            for j, p in enumerate(base):
                o = base[len(base) - 1 - j]
                med = [(p[i] + o[i]) / 2 for i in range(3)]
                v = [med[i] + (p[i] - med[i]) * r for i in range(3)]
                v[1 if vertical else 0] += (1 if vertical else lado) * d
                q.append(corpo.ponto(*v))
            an.append(q)
        corpo.tiras(an, faixa(s) if faixa else mat, inverter=inv)
    ob = corpo.objeto(nome, pai, angulo=32)
    pecas = [ob]
    for nm, a, b in comandos:
        C = Malha()
        ss = [a + FOLGA] + [s for s in cortes if a + .02 < s < b - .02] + [b - FOLGA]
        an = []
        for s in ss:
            q = contorno(s, dobradica + FOLGA / lin(s)[2], 1)
            # nariz arredondado da peça
            m0, m1 = q[len(q) // 2 - 1], q[len(q) // 2]
            f, _ = perfil_naca(lin(s)[3], 0 if vertical else camber, n=n)
            yt, yb = f(dobradica)
            nariz = ponto(s, dobradica - (yt - yb) * .28, (yt + yb) / 2)
            q = q[:len(q) // 2] + [nariz] + q[len(q) // 2:]
            an.append([C.ponto(*p) for p in q])
        C.tiras(an, faixa((a + b) / 2) if faixa else mat, inverter=inv)
        C.tampa(an[0], mat, inv)
        C.tampa(an[-1], mat, not inv)
        f, _ = perfil_naca(lin(a)[3], 0 if vertical else camber, n=n)
        g, _ = perfil_naca(lin(b)[3], 0 if vertical else camber, n=n)
        h0, h1 = Vector(ponto(a, dobradica, sum(f(dobradica)) / 2)), Vector(ponto(b, dobradica, sum(g(dobradica)) / 2))
        ex = (h1 - h0).normalized()
        if not vertical and lado < 0:
            ex = -ex                                     # x local sempre para a esquerda: giro igual nos dois lados
        ref = Vector((1, 0, 0)) if vertical else Vector((0, 1, 0))
        ez = ex.cross(ref).normalized()
        ey = ez.cross(ex).normalized()
        pecas.append(C.objeto(nm, pai, (h0 + h1) / 2, (ex, ey, ez), angulo=40))
    return pecas


# ---------------------------------------------------------------------- peças
def helice(nome, centro, raio, pas, pai, corda=.17, spinner=.16, comp=.32, mat='Preto', matSpin='Pintura', ponta='LuzBranca'):
    M = Malha()
    an = M.torno([(0, .001), (-.015, spinner * .28), (-.07, spinner * .6), (-.16, spinner * .88), (-comp, spinner), (-comp, .001)][::-1], matSpin, (centro[0], centro[1], centro[2] + comp * .6), n=28)
    for k in range(pas):
        a0 = 2 * math.pi * k / pas
        rings = []
        for i in range(11):
            t = i / 10
            r = spinner * .6 + (raio - spinner * .6) * t
            c = corda * (0.55 + 1.5 * t * (1 - t) * 1.25 + .1 * (1 - t)) * (1 if t < .9 else 1 - (t - .9) * 5)
            tor = math.radians(62 - 44 * t ** .7)
            e = .16 - .1 * t
            ring = []
            for x, y in ((-.5, 0), (-.25, .5), (.1, .55), (.5, 0), (.1, -.35), (-.25, -.3)):
                px, pz = x * c * math.cos(tor) - y * e * c * math.sin(tor), x * c * math.sin(tor) + y * e * c * math.cos(tor)
                ring.append(M.ponto(centro[0] + math.cos(a0) * r - math.sin(a0) * px, centro[1] + math.sin(a0) * r + math.cos(a0) * px, centro[2] + pz))
            rings.append(ring)
        M.tiras(rings, lambda i, j: ponta if i == 9 else mat, inverter=False)
        M.tampa(rings[-1], ponta)
    return M.objeto(nome, pai, centro, angulo=45)


def roda(nome, centro, raio, larg, pai, polaina=None):
    M = Malha()
    r, l = raio, larg / 2
    x = centro[0]
    perfil = [(-l * .55, r * .5), (-l * .8, r * .58), (-l, r * .72), (-l * .9, r * .92), (-l * .55, r), (l * .55, r), (l * .9, r * .92), (l, r * .72), (l * .8, r * .58), (l * .55, r * .5)]
    M.torno(perfil, 'Borracha', centro, 'x', 24)
    M.torno([(-l * .5, .001), (-l * .62, r * .2), (-l * .45, r * .32), (-l * .55, r * .5), (l * .55, r * .5), (l * .45, r * .32), (l * .62, r * .2), (l * .5, .001)], 'Metal', centro, 'x', 20)
    return M.objeto(nome, pai, centro, angulo=40)


def polaina(M, c, comp, alt, larg, mat):
    """Carenagem em gota da roda: a parte de baixo aberta pela roda."""
    an = []
    for i in range(13):
        t = i / 12
        z = c[2] + comp * (.42 - t)
        g = (math.sin(math.pi * min(1, t * 1.02) ** .62)) ** .75 if 0 < t < 1 else .02
        an.append([M.ponto(c[0] + math.cos(a) * larg / 2 * max(g, .03), c[1] + (math.sin(a) * alt / 2 * max(g, .03) if math.sin(a) > 0 else math.sin(a) * alt * .34 * max(g, .03)), z) for a in (2 * math.pi * j / 16 for j in range(16))])
    M.tiras(an, mat)
    M.tampa(an[0], mat)
    M.tampa(an[-1], mat)


def banco(M, x, y, z, larg=.46, mat='Banco', enc=.62, cabeca=True):
    """Assento em (x, y, z): y é a altura do estofado, z o encosto."""
    def almofada(c, t, rot=None):
        an = []
        r = rot or Matrix.Identity(3)
        for k, e in ((-1, .82), (-.8, .96), (0, 1), (.8, .96), (1, .82)):
            q = []
            for a in (2 * math.pi * j / 20 for j in range(20)):
                cx, sx = math.cos(a), math.sin(a)
                p = r @ Vector((t[0] / 2 * e * math.copysign(abs(cx) ** .35, cx), k * t[1] / 2, t[2] / 2 * e * math.copysign(abs(sx) ** .35, sx)))
                q.append(M.ponto(c[0] + p.x, c[1] + p.y, c[2] + p.z))
            an.append(q)
        M.tiras(an, mat)
        M.tampa(an[0], mat, True)
        M.tampa(an[-1], mat)
    almofada((x, y - .05, z + .24), (larg, .12, .5))
    almofada((x, y + enc / 2, z - .04), (larg, .11, enc), Matrix.Rotation(math.radians(-100), 3, 'X'))
    if cabeca:
        almofada((x, y + enc + .1, z - .1), (larg * .55, .09, .17), Matrix.Rotation(math.radians(-97), 3, 'X'))
    M.caixa((x, y - .2, z + .22), (larg * .7, .2, .34), 'MetalEscuro')


def tela(M, c, w, h, incl=0, mat='Tela', u=(0, 1)):
    """Tela voltada para trás (para o piloto), com UV: o jogo desenha os instrumentos nela."""
    a = math.radians(incl)
    q = []
    for sx, sy in ((1, -1), (-1, -1), (-1, 1), (1, 1)):
        q.append(M.ponto(c[0] + sx * w / 2, c[1] + sy * h / 2 * math.cos(a), c[2] + sy * h / 2 * math.sin(a)))
    M.face(q, mat, [(u[0], 0), (u[1], 0), (u[1], 1), (u[0], 1)])


def luz(M, c, r, mat):
    M.torno([(-r, .001), (-r * .7, r * .7), (0, r), (r * .7, r * .7), (r, .001)], mat, c, 'z', 10)


# ---------------------------------------------------------------------- níveis de detalhe e saída
def lods(raiz, interior, finos=(), razoes=((.22, 'LOD1'), (.045, 'LOD2')), prefixo=''):
    """
    Versões para longe: uma malha só com tudo o que se vê de fora (sem cabine; hélice e trem ficam de fora: o jogo os desenha
    parados ou recolhidos por conta própria), simplificada.
    """
    dg = bpy.context.evaluated_depsgraph_get()
    fora = set(interior)
    for razao, nome in razoes:
        bm = bmesh.new()
        mats = []
        for ob in list(bpy.data.objects):
            if ob.type != 'MESH' or ob in fora or ob.name.startswith('LOD') or (nome == 'LOD2' and ob in finos):
                continue
            me = ob.data.copy()
            me.transform(mundo_de(ob))
            mapa = []
            for m in me.materials:
                k = 'VidroEscuro' if m.name.startswith('Vidro') else m.name
                if k not in mats:
                    mats.append(k)
                mapa.append(mats.index(k))
            for p in me.polygons:
                p.material_index = mapa[p.material_index]
            bm.from_mesh(me)
            bpy.data.meshes.remove(me)
        me = bpy.data.meshes.new(nome)
        for m in mats:
            me.materials.append(material(m))
        # material_index acima do número de materiais do primeiro objeto é preservado pelo bmesh
        bm.to_mesh(me)
        bm.free()
        ob = bpy.data.objects.new(nome, me)
        bpy.context.scene.collection.objects.link(ob)
        mod = ob.modifiers.new('d', 'DECIMATE')
        mod.ratio = razao
        mod.use_collapse_triangulate = True
        bpy.context.view_layer.update()
        nova = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        ob.modifiers.clear()
        ob.data = nova
        nova.validate()
        nova.name = nome
        for p in nova.polygons:
            p.use_smooth = True
        posicionar(ob, Matrix.Identity(4), raiz)
        fora.add(ob)


def triangulos():
    n = {}
    for ob in bpy.data.objects:
        if ob.type == 'MESH':
            ob.data.calc_loop_triangles()
            n[ob.name] = len(ob.data.loop_triangles)
    return n


def exportar(caminho):
    for ob in bpy.data.objects:
        if '_m' in ob:
            del ob['_m']
    bpy.ops.export_scene.gltf(filepath=caminho, export_format='GLB', export_yup=True, export_apply=False, export_animations=False,
                              export_cameras=False, export_lights=False, export_extras=False)


def fotografar(pasta, nome, vistas, alvo=(0, 1.3, 0), escala=1.0, res=(900, 560), sem=('LOD1', 'LOD2')):
    """Fotos de conferência (Eevee), com um chão e um sol."""
    sc = bpy.context.scene
    for eng in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE'):
        try:
            sc.render.engine = eng
            break
        except TypeError:
            continue
    sc.render.resolution_x, sc.render.resolution_y = res
    for o in sem:
        if o in bpy.data.objects:
            bpy.data.objects[o].hide_render = True
    w = bpy.data.worlds.new('ceu')
    sc.world = w
    w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs[0].default_value = (.55, .68, .85, 1)
    bg.inputs[1].default_value = .7
    sol = bpy.data.objects.new('sol', bpy.data.lights.new('sol', 'SUN'))
    sol.data.energy = 3.2
    sol.rotation_euler = (math.radians(48), 0, math.radians(35))
    sc.collection.objects.link(sol)
    bpy.ops.mesh.primitive_plane_add(size=200, location=(0, 0, 0))
    ch = bpy.context.object
    mm = bpy.data.materials.new('chao')
    mm.use_nodes = True
    next(n for n in mm.node_tree.nodes if n.type == 'BSDF_PRINCIPLED').inputs['Base Color'].default_value = (.2, .2, .2, 1)
    ch.data.materials.append(mm)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    sc.collection.objects.link(cam)
    sc.camera = cam
    for k, v in enumerate(vistas):
        if v is None:
            continue
        p, a, lente = v[0], v[1] if len(v) > 1 and v[1] else alvo, v[2] if len(v) > 2 else 45
        cam.data.lens = lente
        cam.data.clip_start = .02
        cam.location = B(p)
        cam.rotation_euler = (B(a) - B(p)).to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = f'{pasta}/{nome}_{k}.png'
        bpy.ops.render.render(write_still=True)


def argumentos():
    return sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
