# Body-kit (aerofólio, para-choques e saias laterais) sob medida para o Civic e o Astra.
#
# Cada peça é modelada em cima da geometria do próprio carro: a superfície do para-choque original,
# a lateral da carroceria entre as rodas e a tampa do porta-malas são "tateadas" com raios (BVH), e a
# peça do kit nasce a poucos centímetros dessas superfícies. Assim ela acompanha os contornos do carro
# (sem flutuar nem afundar) e as proporções ficam as do carro, não as de outro modelo redimensionado.
#
# As peças são objetos Kit_* (mesmo padrão do Chevette) na coleção Body_Kit; o jogo as esconde ao carregar
# e as mostra quando instaladas (vehicles.config.js -> bodyKit). Os materiais são os do próprio carro:
# a pintura (Pintura_<carro>, que o jogo tinge com a cor da peça) e o Plástico_Preto.
#
# Cada carro tem duas opções de aerofólio: o GT (asa alta sobre hastes, Kit_Aerofolio) e o clássico
# (lâmina larga e grossa, com o bordo de fuga levantado, apoiada em dois pés largos na tampa; Kit_Aerofolio_Classico).
# O clássico também existe no Chevette (cujas outras peças foram feitas à mão, fora deste script).
#
# Uso (Blender), com o .blend do carro aberto:
#   ns = {'__file__': r'<repo>/blender/scripts/importados/body_kit.py'}
#   exec(open(ns['__file__'], encoding='utf-8').read(), ns)
#   ns['run']('civic_cupe')                                    # 'astra', 'civic_cupe' ou 'chevette': todas as peças do script
#   ns['run']('astra', partes=('aerofolio_classico',))        # só uma peça (as outras Kit_* ficam como estão)
# Roda no .blend aberto, recria só os Kit_* pedidos, exporta o GLB (sem mexer no resto do modelo) e salva o .blend.
import bpy, bmesh, math, os
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

C = {}
exec(open(os.path.join(os.path.dirname(__file__), 'comum.py'), encoding='utf-8').read(), C)
PRETO = 'Plastico_Preto'

# --------------------------------------------------------------------------------------------- projeto
# Números de projeto de cada carro (o encaixe vem da medição; aqui só o desenho). Alturas em metros,
# "d" = quanto a peça sai para fora da superfície original naquela altura.
CARROS = {
    'civic_cupe': dict(
        blend='civic_cupe.blend', glb='civic_cupe.glb', pintura='Pintura_Civic',
        frente=dict(
            objeto='Para_Choque_Dianteiro', z_ref=0.46,
            perfil=[(0.655, -0.008), (0.60, 0.016), (0.52, 0.032), (0.42, 0.038), (0.33, 0.040), (0.27, 0.056), (0.228, 0.080), (0.205, 0.088)],
            fundo=0.200,
            # (x0, x1, z0, z1, profundidade, preto, espelhar, ripas)
            bolsos=[(-0.285, 0.285, 0.415, 0.545, 0.050, False, False, ()),            # recuo da placa
                    (-0.455, 0.455, 0.262, 0.388, 0.052, True, False, (0.300, 0.340)),  # entrada de ar central
                    (0.540, 0.745, 0.272, 0.392, 0.050, True, True, (0.312, 0.352))],   # entradas laterais
            lip=dict(z0=0.172, z1=0.206, alcance=0.125, frac=0.82),
            canard=None),
        tras=dict(
            objeto='Para_Choque_Traseiro', z_ref=0.50,
            perfil=[(0.668, -0.008), (0.62, 0.014), (0.55, 0.028), (0.46, 0.034), (0.38, 0.034), (0.325, 0.040)],
            fundo=0.318,
            bolsos=[(-0.60, 0.60, 0.335, 0.425, 0.034, True, False, ())],
            lip=dict(z0=0.205, z1=0.236, alcance=0.105, frac=0.80),
            aletas=dict(n=7, x=0.56, z_topo=0.322, z_base=0.206, alcance=0.105, esp=0.013)),
        saia=dict(arco_f=0.42, arco_t=0.44, z_topo=0.468, z_preto=0.262, fundo_corpo=0.285,
                  perfil=[(0.468, 0.000), (0.452, 0.020), (0.40, 0.038), (0.32, 0.048), (0.25, 0.046), (0.205, 0.038), (0.176, 0.024)],
                  z_fundo=0.172),
        asa=dict(pos=0.60, corda=0.255, altura=0.150, passo=7.0, fx=0.60, placa_h=0.085, placa_t=0.014,
                 haste=dict(larg=0.060, esp=0.028), folga_borda=0.012, camber=0.05, espessura=0.13),
        asa2=dict(curva=0.018, margem_x=0.030, avanco=0.010, corda=0.270, esp=0.064, folga=0.036, passo=9.0, lip=0.022,
                  pe=dict(larg=0.100, margem=0.022, u0=0.06, u1=0.94)),
    ),
    'astra': dict(
        blend='astra.blend', glb='astra.glb', pintura='Pintura_Astra',
        frente=dict(
            objeto='Para_Choque_Dianteiro', z_ref=0.42, z_max=0.54, corte=0.50,
            perfil=[(0.520, -0.012), (0.500, -0.004), (0.46, 0.014), (0.40, 0.030), (0.34, 0.040), (0.285, 0.054), (0.245, 0.078), (0.226, 0.090)],
            fundo=0.222,
            bolsos=[(-0.46, 0.46, 0.300, 0.405, 0.044, True, False, (0.330, 0.370)),
                    (0.540, 0.730, 0.300, 0.405, 0.042, True, True, (0.330, 0.368))],
            lip=dict(z0=0.188, z1=0.226, alcance=0.130, frac=0.82),
            canard=None),
        tras=dict(
            objeto='Para_Choque_Traseiro', z_ref=0.46,
            perfil=[(0.650, -0.008), (0.60, 0.014), (0.52, 0.028), (0.43, 0.034), (0.35, 0.036), (0.30, 0.040)],
            fundo=0.292,
            bolsos=[(-0.56, 0.56, 0.310, 0.400, 0.034, True, False, ())],
            lip=dict(z0=0.205, z1=0.236, alcance=0.105, frac=0.80),
            aletas=dict(n=7, x=0.52, z_topo=0.300, z_base=0.205, alcance=0.105, esp=0.013)),
        saia=dict(arco_f=0.40, arco_t=0.42, z_topo=0.470, z_preto=0.262, fundo_corpo=0.262,
                  perfil=[(0.470, 0.000), (0.454, 0.020), (0.40, 0.036), (0.32, 0.046), (0.25, 0.044), (0.205, 0.036), (0.176, 0.024)],
                  z_fundo=0.172),
        asa=dict(pos=0.50, corda=0.225, altura=0.130, passo=6.0, fx=0.58, placa_h=0.080, placa_t=0.014,
                 haste=dict(larg=0.055, esp=0.028), folga_borda=0.010, camber=0.04, espessura=0.12),
        asa2=dict(modelo='astra_g', corda=0.185, esp=0.044, esp_pe=0.074, folga=0.042, passo=8.0, raio=0.075, arco=0.012,
                  flare=0.045, curva_planta=0.030, lip=0.009, balanco=0.004),
    ),
    # O Chevette só ganha o aerofólio clássico por aqui: as outras peças dele já existiam (a tampa é curta e plana).
    'chevette': dict(
        blend='chevette.blend', glb='chevette.glb', pintura='Pintura_Branca', partes=('aerofolio_classico',),
        tipos_glb=('MESH', 'EMPTY', 'CURVE', 'FONT'),      # o modelo tem rodas e volante em vazios, borrachas em curvas, emblemas em texto
        asa2=dict(curva=0.018, margem_x=0.030, avanco=-0.020, corda=0.250, esp=0.060, folga=0.036, passo=8.0, lip=0.020,
                  pe=dict(larg=0.096, margem=0.022, u0=0.06, u1=0.94)),
    ),
}


# ------------------------------------------------------------------------------------------- utilidades
def suave(t):
    t = min(1.0, max(0.0, t))
    return t * t * (3 - 2 * t)


def mundo(o):
    M = np.array(o.matrix_world)
    return C['coords'](o.data) @ M[:3, :3].T + M[:3, 3]


class Raio:
    """Lança raios contra um conjunto de objetos (coordenadas do mundo) e devolve o ponto mais próximo."""

    def __init__(self, nomes):
        dg = bpy.context.evaluated_depsgraph_get()
        self.arvores = []
        for n in nomes:
            o = bpy.data.objects.get(n)
            if o is not None:
                self.arvores.append((BVHTree.FromObject(o, dg), o.matrix_world.copy(), o.matrix_world.inverted()))

    def __call__(self, origem, direcao, alcance=10.0):
        melhor = None
        for arvore, M, Mi in self.arvores:
            loc, _, _, dist = arvore.ray_cast(Mi @ Vector(origem), (Mi.to_3x3() @ Vector(direcao)).normalized(), alcance)
            if loc is not None and (melhor is None or dist < melhor[1]):
                melhor = (M @ loc, dist)
        return melhor[0] if melhor else None


def corpo_nomes(extra_preto=True):
    """Objetos que formam a casca externa do carro (pintura e plástico preto fixo), sem rodas, vidros, interior nem o kit."""
    out = []
    for o in bpy.data.objects:
        if o.type != 'MESH' or o.name.startswith(('Roda_', 'Pinca', 'Kit_', 'Retrovisor', 'Volante', 'Vidro', 'Forro', 'Fixo_Interior', 'Fixo_Vidro', 'Fixo_Placa', 'Luz_', 'Seta', 'Farol')):
            continue
        mats = [m.name for m in o.data.materials if m]
        if any(m.startswith('Pintura_') for m in mats) or (extra_preto and o.name.startswith('Fixo_Plastico_Preto')):
            out.append(o.name)
    return out


class Malha:
    """Constrói uma malha fechada em bmesh, com um material por face (0 = pintura, 1 = plástico preto)."""

    def __init__(self):
        self.bm = bmesh.new()

    def varrer(self, aneis, mat=lambda i, j: 0, tampas=True):
        """aneis: lista de anéis (lista de Vector) com o mesmo número de pontos; une anel a anel."""
        bm = self.bm
        vs = [[bm.verts.new(p) for p in anel] for anel in aneis]
        n = len(vs[0])
        for i in range(len(vs) - 1):
            for j in range(n):
                k = (j + 1) % n
                try:
                    f = bm.faces.new((vs[i][j], vs[i][k], vs[i + 1][k], vs[i + 1][j]))
                except ValueError:
                    continue                      # face degenerada (pontos repetidos)
                f.material_index = mat(i, j)
        if tampas:
            for anel in (vs[0], vs[-1][::-1]):
                try:
                    f = bm.faces.new(anel)
                    f.material_index = mat(0, 0)
                except ValueError:
                    pass
        return vs

    def prisma(self, poligono, x0, x1, material=0):
        """Poligono no plano YZ (lista de (y, z), convexo ou simples) extrudado em X de x0 a x1."""
        self.varrer([[Vector((x0, y, z)) for y, z in poligono], [Vector((x1, y, z)) for y, z in poligono]], lambda i, j: material)

    def fechar(self):
        """Orienta as faces para fora e tria as tampas (antes de juntar malhas abertas, que confundem a orientação)."""
        bm = self.bm
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        grandes = [f for f in bm.faces if len(f.verts) > 4]
        if grandes:
            bmesh.ops.triangulate(bm, faces=grandes, quad_method='BEAUTY', ngon_method='EAR_CLIP')

    def anexar_acima(self, nome, z_corte, razao=0.5):
        """Copia para esta malha as faces da peça original acima de z_corte (a parte alta do nariz, que o kit não refaz)."""
        o = bpy.data.objects[nome]
        tmp = bpy.data.meshes.new('tmp_' + nome)
        bm2 = bmesh.new()
        bm2.from_mesh(o.data)
        bmesh.ops.transform(bm2, matrix=o.matrix_world, verts=bm2.verts)
        bmesh.ops.delete(bm2, geom=[f for f in bm2.faces if f.calc_center_median().z < z_corte], context='FACES')
        bmesh.ops.delete(bm2, geom=[v for v in bm2.verts if not v.link_faces], context='VERTS')
        bm2.to_mesh(tmp)
        bm2.free()
        t = bpy.data.objects.new('tmp', tmp)
        bpy.context.scene.collection.objects.link(t)
        C['dizimar'](t, razao)
        bm3 = bmesh.new()
        bm3.from_mesh(t.data)
        bm3.to_mesh(tmp)
        for f in bm3.faces:
            f.material_index = 0
        offset = len(self.bm.verts)
        novos = {}
        for v in bm3.verts:
            novos[v.index] = self.bm.verts.new(v.co)
        for f in bm3.faces:
            try:
                nf = self.bm.faces.new([novos[v.index] for v in f.verts])
                nf.material_index = 0
            except ValueError:
                pass
        bm3.free()
        bpy.data.objects.remove(t)
        bpy.data.meshes.remove(tmp)

    def objeto(self, nome, materiais, colecao, orientar=True):
        bm = self.bm
        if orientar:
            self.fechar()
        for f in bm.faces:
            f.smooth = True
        for e in bm.edges:
            if len(e.link_faces) == 2:
                e.smooth = e.calc_face_angle(0.0) < math.radians(38)
        me = bpy.data.meshes.new(nome)
        bm.to_mesh(me)
        bm.free()
        for m in materiais:
            me.materials.append(bpy.data.materials[m])
        o = bpy.data.objects.new(nome, me)
        colecao.objects.link(o)
        return o


# ------------------------------------------------------------------------------- superfície radial (para-choques)
class Superficie:
    """Contorno de um para-choque original medido por raios horizontais que partem de fora em direção ao eixo.

    theta = 0 aponta para a frente (ou para trás); positivo é o lado esquerdo (+X). A distância do eixo até a
    superfície mais externa, em cada (theta, altura), vira a tabela R. A tabela é dilatada (fecha furos de
    grade e faróis de milha) e suavizada: a peça nova acompanha a "pele" do carro e não os recortes da peça antiga.
    """

    def __init__(self, nome, y_eixo, sentido, z_ref, z_max=9.0, margem=0.010):
        self.raio = Raio([nome])
        self.C0 = Vector((0.0, y_eixo, 0.0))
        self.s = sentido
        self.zs = np.arange(0.10, 0.95, 0.01)
        passo = math.radians(1.0)
        # abertura angular: até onde o raio na altura de referência ainda acerta o para-choque
        n = 0
        while n < 88 and self.acerto(math.radians(n + 1), z_ref):
            n += 1
        self.n = n
        self.th = np.arange(0, n + 1) * passo
        R = np.full((n + 1, len(self.zs)), np.nan)
        for i, t in enumerate(self.th):
            for j, z in enumerate(self.zs):
                r = self.acerto(t, z)
                if r:
                    R[i, j] = r
        # borda de cima e de baixo da peça original, medidas ANTES de dilatar (a dilatação engordaria a borda e a peça
        # nova cobriria a grade e os faróis que ficam logo acima do para-choque)
        self.topo = np.array([self.zs[np.where(~np.isnan(c))[0].max()] if (~np.isnan(c)).any() else np.nan for c in R])
        self.base = np.array([self.zs[np.where(~np.isnan(c))[0].min()] if (~np.isnan(c)).any() else np.nan for c in R])
        R = self.dilatar(R, 3, 4)
        for i in range(n + 1):                       # estende cada coluna para cima e para baixo com o valor da borda
            ok = ~np.isnan(R[i])
            if ok.any():
                R[i] = np.interp(self.zs, self.zs[ok], R[i][ok])
        # colunas sem nenhum acerto (raro): copia a vizinha
        for i in range(n, -1, -1):
            if np.isnan(R[i]).all():
                R[i] = R[min(i + 1, n)]
        for arr in (self.topo, self.base):
            ok = ~np.isnan(arr)
            arr[~ok] = np.interp(np.where(~ok)[0], np.where(ok)[0], arr[ok])
        self.topo = np.minimum(self.topo, z_max)
        # a borda de cima não pode passar da original em nenhum ponto: filtro de mínimo (janela de 5 colunas) antes de suavizar
        self.topo = np.array([self.topo[max(0, i - 2):i + 3].min() for i in range(len(self.topo))])
        # suaviza ao longo de theta (janela de 7 colunas) e de z (5 linhas) duas vezes: sobra o "casco" do para-choque,
        # sem vincos nem os furos da grade; a margem garante que a peça nova fique por fora da original
        def blur(a, w, eixo):
            k = np.ones(w) / w
            h = w // 2
            if a.ndim == 1:
                return np.convolve(np.concatenate([[a[0]] * h, a, [a[-1]] * h]), k, 'valid')
            if eixo == 0:
                return np.stack([blur(a[:, j], w, 0) for j in range(a.shape[1])], axis=1)
            return np.stack([blur(a[i], w, 1) for i in range(a.shape[0])], axis=0)
        for _ in range(2):
            R = blur(blur(R, 7, 0), 5, 1)
        self.R = R + margem
        self.topo = blur(blur(self.topo, 5, 0), 5, 0)
        self.base = blur(blur(self.base, 5, 0), 5, 0)

    def dir(self, t):
        return Vector((math.sin(t), self.s * math.cos(t), 0.0))

    def acerto(self, t, z, alcance=3.5):
        d = self.dir(t)
        p = self.raio(self.C0 + d * alcance + Vector((0, 0, z)), -d, alcance * 2)
        return None if p is None else math.hypot(p.x - self.C0.x, p.y - self.C0.y)

    @staticmethod
    def dilatar(R, kt, kz):
        A = np.where(np.isnan(R), -np.inf, R)
        Ap = np.pad(A, ((kt, kt), (kz, kz)), constant_values=-np.inf)
        out = np.full(A.shape, -np.inf)
        for a in range(2 * kt + 1):
            for b in range(2 * kz + 1):
                out = np.maximum(out, Ap[a:a + A.shape[0], b:b + A.shape[1]])
        out[np.isinf(out)] = np.nan
        return out

    # leituras (theta com sinal; a tabela é simétrica)
    def _i(self, t):
        return min(max(abs(t) / math.radians(1.0), 0.0), self.n)

    def lerp1(self, arr, t):
        f = self._i(t)
        i0 = int(f)
        i1 = min(i0 + 1, self.n)
        return arr[i0] + (arr[i1] - arr[i0]) * (f - i0)

    def r(self, t, z):
        f = self._i(t)
        i0 = int(f)
        i1 = min(i0 + 1, self.n)
        g = min(max((z - self.zs[0]) / 0.01, 0.0), len(self.zs) - 1.001)
        j0 = int(g)
        a = self.R[i0, j0] + (self.R[i0, j0 + 1] - self.R[i0, j0]) * (g - j0)
        b = self.R[i1, j0] + (self.R[i1, j0 + 1] - self.R[i1, j0]) * (g - j0)
        return a + (b - a) * (f - i0)

    def ponto(self, t, z, d, z_apoio=None):
        """Ponto à altura z, a d metros para fora da pele original (medida na altura z_apoio, por padrão z)."""
        za = z if z_apoio is None else z_apoio
        za = min(max(za, self.lerp1(self.base, t)), self.lerp1(self.topo, t))
        r = self.r(t, za) + d
        dd = self.dir(t)
        return Vector((self.C0.x + dd.x * r, self.C0.y + dd.y * r, z))

    def theta_de_x(self, x, z):
        """Ângulo em que a superfície original cruza a posição lateral x (para alinhar bordas de recortes)."""
        lo, hi = 0.0, math.radians(self.n)
        for _ in range(40):
            mid = (lo + hi) / 2
            if self.r(mid, z) * math.sin(mid) < abs(x):
                lo = mid
            else:
                hi = mid
        return math.copysign((lo + hi) / 2, x)

    def afunilar(self, t, larg=math.radians(11)):
        """1 no meio, 0 na ponta do contorno: a peça encosta na carroceria sem degrau."""
        return suave((math.radians(self.n) - abs(t)) / larg)


def para_choque(S, P, lado, colecao, cor):
    """Casca do para-choque (fechada), com recuos pretos, ripas e lábio inferior. S = Superficie, P = projeto."""
    m = Malha()
    perfil = list(P['perfil'])
    bolsos = []
    for (x0, x1, z0, z1, prof, preto, espelhar, ripas) in P['bolsos']:
        for sinal in ((1, -1) if espelhar else (1,)):
            xa, xb = (x0, x1) if sinal > 0 else (-x1, -x0)
            ta, tb = sorted((S.theta_de_x(xa, (z0 + z1) / 2), S.theta_de_x(xb, (z0 + z1) / 2)))
            bolsos.append(dict(t0=ta, t1=tb, z0=z0, z1=z1, prof=prof, preto=preto, ripas=ripas))
    # colunas: uniformes a cada 2,5° mais as bordas dos recuos (duas por borda: parede quase vertical)
    n = S.n
    ths = set(np.radians(np.arange(-n, n + 0.01, 2.5)).round(6))
    ths |= {round(float(t), 6) for t in (-math.radians(n), math.radians(n))}
    for b in bolsos:
        for t in (b['t0'], b['t1']):
            ths |= {round(t - 0.0008, 6), round(t + 0.0008, 6)}
    ths = sorted(ths)
    # linhas: as do perfil mais as bordas dos recuos
    zs = {z for z, _ in perfil}
    for b in bolsos:
        zs |= {b['z0'] - 0.0015, b['z0'] + 0.0015, b['z1'] - 0.0015, b['z1'] + 0.0015}
    zs = sorted(zs, reverse=True)
    pz = [z for z, _ in perfil]
    pd = [d for _, d in perfil]
    d_perfil = lambda z: float(np.interp(-z, [-q for q in pz], pd))

    def dentro(t, z):
        for k, b in enumerate(bolsos):
            if b['t0'] - 1e-7 <= t <= b['t1'] + 1e-7 and b['z0'] - 1e-7 <= z <= b['z1'] + 1e-7:
                return k
        return -1

    aneis, bolso_de = [], []
    for t in ths:
        f = S.afunilar(t)
        topo = S.lerp1(S.topo, t) - 0.010
        anel, pk = [], []
        for idx, z in enumerate(zs):
            ze = min(z, topo - 0.006 * idx)                # a borda de cima acompanha a do para-choque original
            k = dentro(t, z)
            d = d_perfil(z) * f - (bolsos[k]['prof'] * f if k >= 0 else 0.0)
            anel.append(S.ponto(t, ze, d, z_apoio=ze))
            pk.append(k)
        z_fundo = min(zs[-1], P['fundo'])
        anel.append(S.ponto(t, z_fundo, -0.09, z_apoio=z_fundo))              # fundo recolhido para dentro do carro
        anel.append(S.ponto(t, topo, -0.09, z_apoio=topo))                     # parede de trás
        pk += [-1, -1]
        aneis.append(anel)
        bolso_de.append(pk)

    def mat(i, j):
        a, b = bolso_de[i], bolso_de[i + 1]
        m_ = len(a)
        ks = [a[j], a[(j + 1) % m_], b[j], b[(j + 1) % m_]]
        dentro_n = [k for k in ks if k >= 0]
        if len(dentro_n) >= 2 and bolsos[dentro_n[0]]['preto']:
            return 1
        return 0

    m.varrer(aneis, mat)
    m.fechar()
    # ripas horizontais dentro dos recuos pretos (na cor da pintura)
    for b in bolsos:
        if not b['ripas']:
            continue
        ts = [b['t0'] + (b['t1'] - b['t0']) * q / 10 for q in range(11)]
        for zr in b['ripas']:
            rings = []
            for t in ts:
                dbase = d_perfil(zr) - b['prof']
                pts = [(dbase - 0.004, zr + 0.0065), (dbase + 0.024, zr + 0.0065), (dbase + 0.024, zr - 0.0065), (dbase - 0.004, zr - 0.0065)]
                rings.append([S.ponto(t, z, d, z_apoio=zr) for d, z in pts])
            m.varrer(rings, lambda i, j: 0)
    # lábio inferior (preto): vai de ponta a ponta, afinando nas pontas
    L = P['lip']
    tl = math.radians(S.n) * L['frac']
    ts = np.radians(np.linspace(-math.degrees(tl), math.degrees(tl), 41))
    rings = []
    for t in ts:
        f = suave((tl - abs(t)) / math.radians(18))
        a = L['alcance'] * (0.15 + 0.85 * f)
        z0, z1 = L['z0'], L['z1']
        base_d = d_perfil(P['fundo']) * S.afunilar(t) * 0.9
        pts = [(-0.04, z1), (base_d + a * 0.90, z1), (base_d + a, z1 - 0.007), (base_d + a, z0 + 0.010), (base_d + a * 0.92, z0), (-0.04, z0)]
        rings.append([S.ponto(t, z, d, z_apoio=z1) for d, z in pts])
    m.varrer(rings, lambda i, j: 1)
    # aletas do difusor (traseiro): ligam o para-choque ao lábio
    A = P.get('aletas')
    if A:
        for q in range(A['n']):
            x = -A['x'] + 2 * A['x'] * q / (A['n'] - 1)
            t = S.theta_de_x(x, A['z_topo'])
            r0 = S.r(t, A['z_topo'])
            dd = S.dir(t)
            def pt(d, z):
                r = r0 + d
                return Vector((S.C0.x + dd.x * r, S.C0.y + dd.y * r, z))
            poli = [(-0.03, A['z_topo'] + 0.02), (A['alcance'] * 0.30, A['z_topo'] + 0.01), (A['alcance'] * 0.95, A['z_base'] + 0.032), (A['alcance'] * 0.95, A['z_base']), (-0.03, A['z_base'])]
            lat = Vector((math.cos(t), -S.s * math.sin(t), 0)) * (A['esp'] / 2)
            m.varrer([[pt(d, z) - lat for d, z in poli], [pt(d, z) + lat for d, z in poli]], lambda i, j: 1)
    m.fechar()
    if P.get('corte'):          # o para-choque original também faz o nariz: o que fica acima do corte vem da peça original
        m.anexar_acima(P['objeto'], P['corte'] + 0.012, 0.5)
    return m.objeto(P['nome'], [cor, PRETO], colecao, orientar=False)


# ------------------------------------------------------------------------------------------------ saias
def saia_lateral(K, P, lado, colecao, cor, y_roda_f, y_roda_t):
    """Saia lateral (lado = +1 esquerda, -1 direita): entre as rodas, acompanhando a lateral da carroceria."""
    raio = K['raio_corpo']
    y0, y1 = y_roda_f + P['arco_f'], y_roda_t - P['arco_t']
    ys = np.concatenate([[y0], np.linspace(y0 + 0.02, y1 - 0.02, 48), [y1]])
    perfil = P['perfil']
    z_lo, z_hi = P['fundo_corpo'] + 0.015, P['z_topo']

    def x_corpo(y, z):
        zc = min(max(z, z_lo), z_hi)
        p = raio((lado * 2.5, y, zc), (-lado, 0, 0), 5)
        return None if p is None else abs(p.x)

    # lateral da carroceria em cada seção, em 4 alturas (suavizada ao longo do comprimento)
    zl = [z_lo, (z_lo + z_hi) / 2, z_hi]
    X = np.array([[x_corpo(y, z) if x_corpo(y, z) is not None else np.nan for z in zl] for y in ys])
    for j in range(X.shape[1]):
        ok = ~np.isnan(X[:, j])
        X[:, j] = np.interp(ys, ys[ok], X[ok, j])
    k = np.ones(5) / 5
    X = np.stack([np.convolve(np.concatenate([[X[0, j]] * 2, X[:, j], [X[-1, j]] * 2]), k, 'valid') for j in range(3)], axis=1)
    m = Malha()
    aneis, zs_ring = [], []
    comp = y1 - y0
    for i, y in enumerate(ys):
        u = (y - y0) / comp
        f = 0.06 + 0.94 * min(suave(u / 0.16), suave((1 - u) / 0.16))
        anel, zr = [], []
        for z, d in perfil:
            xb = float(np.interp(z, zl, X[i]))
            z2 = z + (1 - f) * max(0.0, P['fundo_corpo'] + 0.012 - z)
            anel.append(Vector((lado * (xb + d * f), y, z2)))
            zr.append(z)
        xb_b = float(np.interp(P['z_fundo'], zl, X[i]))
        anel.append(Vector((lado * (xb_b - 0.034), y, P['z_fundo'] + (1 - f) * (P['fundo_corpo'] - P['z_fundo']))))
        anel.append(Vector((lado * (float(X[i][2]) - 0.034), y, z_hi)))
        zr += [P['z_fundo'], z_hi]
        aneis.append(anel)
        zs_ring = zr

    def mat(i, j):
        z_a = zs_ring[j]
        z_b = zs_ring[(j + 1) % len(zs_ring)]
        return 1 if max(z_a, z_b) <= P['z_preto'] and j <= len(perfil) - 1 else 0

    m.varrer(aneis, mat)
    return m.objeto(P['nome'], [cor, PRETO], colecao)


# ------------------------------------------------------------------------------------------------- aerofólio
def perfil_asa(corda, espessura_rel, camber, n=22):
    """Seção de asa (NACA de 4 dígitos simplificada) com a parte curva para baixo (gera downforce).
    Devolve a lista de (u, v) do contorno: do bordo de ataque (u = 0) pelo intradorso, até o de fuga, e de volta."""
    u = (1 - np.cos(np.linspace(0, math.pi, n))) / 2
    t = espessura_rel
    yt = 5 * t * (0.2969 * np.sqrt(u) - 0.1260 * u - 0.3516 * u ** 2 + 0.2843 * u ** 3 - 0.1036 * u ** 4)
    yc = camber * (1 - (2 * u - 1) ** 2) * 0.5
    sup = [(c * corda, (y + w) * corda) for c, y, w in zip(u, yc, yt)]
    inf = [(c * corda, (y - w) * corda) for c, y, w in zip(u, yc, yt)]
    # "para baixo": espelha em v (a barriga fica embaixo)
    sup = [(a, -b) for a, b in sup]
    inf = [(a, -b) for a, b in inf]
    return sup + inf[::-1][1:-1]


def aerofolio(K, P, colecao, cor):
    """Asa sobre a tampa do porta-malas: a largura e a altura vêm do próprio porta-malas; as hastes pousam na tampa."""
    raio = K['raio_tampa']
    pts = mundo(bpy.data.objects[K['tampa']])
    y_min, y_max = float(pts[:, 1].min()), float(pts[:, 1].max())
    yc = y_min + P['pos'] * (y_max - y_min)
    faixa = pts[(np.abs(pts[:, 1] - yc) < 0.04) & (pts[:, 2] > pts[:, 2].max() - 0.12)]
    meia = float(np.abs(faixa[:, 0]).max()) if len(faixa) else float(np.abs(pts[:, 0]).max()) * 0.9

    def z_tampa(x, y):
        p = raio((x, y, 2.5), (0, 0, -1), 5)
        return p.z if p is not None else None

    fx = P['fx'] * meia
    zs = [z_tampa(x, y) for x in (-fx, 0.0, fx) for y in (yc - 0.10, yc, yc + 0.10)]
    zs = [z for z in zs if z is not None]
    z_topo = max(zs) if zs else float(pts[:, 2].max())
    c = P['corda']
    z_asa = z_topo + P['altura']             # centro do bordo de ataque da asa
    ang = math.radians(P['passo'])
    meia_asa = meia - 0.012
    # lâmina da asa
    sec = perfil_asa(c, P['espessura'], P['camber'])
    u0 = 0.32 * c

    def to_yz(u, v):
        du = u - u0
        return (yc + du * math.cos(ang) - v * math.sin(ang), z_asa + v * math.cos(ang) + du * math.sin(ang))

    poligono = [to_yz(u, v) for u, v in sec]
    m = Malha()
    # lâmina com pontas arredondadas por chanfro: uma seção ligeiramente menor nas pontas
    ring = lambda x, e: [Vector((x, yc + (y - yc) * e, z_asa + (z - z_asa) * e)) for y, z in poligono]
    m.varrer([ring(-meia_asa, 0.80), ring(-meia_asa + 0.012, 1.0), ring(meia_asa - 0.012, 1.0), ring(meia_asa, 0.80)], lambda i, j: 0)
    # gurney (borda preta no bordo de fuga)
    y_fuga, z_fuga = to_yz(c, 0.0)
    m.prisma([(y_fuga - 0.012, z_fuga + 0.004), (y_fuga + 0.004, z_fuga + 0.034), (y_fuga + 0.010, z_fuga + 0.034), (y_fuga + 0.008, z_fuga - 0.004)],
             -meia_asa + 0.02, meia_asa - 0.02, 1)
    # placas laterais
    ph = P['placa_h']
    y_f, y_t = yc - u0 - 0.018, yc + (c - u0) + 0.030
    z_b = z_asa - 0.045
    placa = [(y_f + 0.025, z_b + 0.004), (y_t - 0.03, z_b + 0.016), (y_t, z_b + 0.045), (y_t, z_b + ph), (y_t - 0.05, z_b + ph - 0.004),
             (y_f + 0.07, z_b + ph * 0.62), (y_f, z_b + ph * 0.50), (y_f, z_b + 0.030)]
    for s in (-1, 1):
        x_in = s * (meia_asa - 0.004)
        x_out = s * (meia_asa - 0.004 + P['placa_t'])
        m.prisma(placa, min(x_in, x_out), max(x_in, x_out), 0)
    # hastes (pretas) pousando na tampa
    H = P['haste']
    for s in (-1, 1):
        x = s * fx
        ya, yb = yc - 0.5 * H['larg'] - 0.01, yc + 0.5 * H['larg'] + 0.01
        za, zb = z_tampa(x, ya), z_tampa(x, yb)
        za = (za if za is not None else z_topo) - 0.016
        zb = (zb if zb is not None else z_topo) - 0.016
        z_cima = z_asa - 0.012
        haste = [(ya, za), (yb, zb), (yc + 0.038, z_cima), (yc - 0.062, z_cima)]
        m.prisma(haste, x - H['esp'] / 2, x + H['esp'] / 2, 1)
        # base achatada, assentada na curva da tampa
        yb0, yb1 = yc - 0.075, yc + 0.075
        zb0, zb1 = z_tampa(x, yb0), z_tampa(x, yb1)
        if zb0 is not None and zb1 is not None:
            m.prisma([(yb0, zb0 - 0.012), (yb1, zb1 - 0.012), (yb1, zb1 + 0.010), (yb0, zb0 + 0.010)], x - H['esp'] / 2 - 0.022, x + H['esp'] / 2 + 0.022, 1)
    return m.objeto(P['nome'], [cor, PRETO], colecao)


def aerofolio_classico(K, P, colecao, cor):
    """Aerofólio clássico, de tampa: lâmina larga e grossa (chata embaixo, abaulada em cima, bordo de fuga levantado)
    que cobre a largura da tampa e se apoia em dois pés largos. Nasce na base do vidro traseiro: o bordo de ataque
    vem da medição de onde a tampa começa, a altura vem da maior elevação (tampa ou vidro) sob a lâmina e os pés
    pousam na tampa. Fica toda na cor da carroceria."""
    raio, tampa = K['raio_sup'], Raio([K['tampa']])
    pts = mundo(bpy.data.objects[K['tampa']])
    meia = float(np.abs(pts[:, 0]).max()) - P['margem_x']
    # onde a tampa começa (a que altura y o vidro termina): primeira acerto de cima para baixo no meio da tampa
    ini = None
    for y in np.arange(float(pts[:, 1].min()), float(pts[:, 1].max()), 0.004):
        if any(tampa((x, y, 3.0), (0, 0, -1), 6) is not None for x in (-0.25, 0.0, 0.25)):
            ini = float(y)
            break
    if ini is None:
        ini = float(pts[:, 1].min())
    c, esp, ang = P['corda'], P['esp'], math.radians(P['passo'])
    y_le = ini - P['avanco']
    ca, sa = math.cos(ang), math.sin(ang)

    def z_sup(x, y):
        q = raio((x, y, 3.0), (0, 0, -1), 6)
        return q.z if q is not None else None

    # linha da barriga da lâmina (z em função de y): reta inclinada com o bordo de fuga mais baixo
    tg = sa / ca
    folga_u = 0.4 * esp                       # a barriga fica até 0,4*esp abaixo da linha da corda
    z_le = -1e9
    for x in np.linspace(-meia, meia, 15):
        for y in np.linspace(y_le, y_le + c * ca, 9):
            z = z_sup(x, y)
            if z is not None:
                z_le = max(z_le, z + P['folga'] + folga_u + (y - y_le) * tg)

    # seção: u = fração da corda; espessura NACA, 60% para cima (abaulado) e 40% para baixo; lábio levantado no fim
    n = 26
    us = (1 - np.cos(np.linspace(0, math.pi, n))) / 2
    yt = 5 * (0.2969 * np.sqrt(us) - 0.1260 * us - 0.3516 * us ** 2 + 0.2843 * us ** 3 - 0.1036 * us ** 4)
    yt = yt / yt.max() * esp                   # espessura total máxima = esp
    lip = np.array([P['lip'] * suave((u - 0.80) / 0.20) for u in us])
    cima = [(u * c, 0.6 * t + l) for u, t, l in zip(us, yt, lip)]
    baixo = [(u * c, -0.4 * t) for u, t in zip(us, yt)]
    sec = cima + baixo[::-1][1:-1]

    def yz(u, v):                              # corda inclinada: ponto (u, v) da seção -> (y, z) do mundo
        return (y_le + u * ca - v * sa, z_le - u * sa + v * ca)

    poligono = [yz(u, v) for u, v in sec]
    cy = sum(p[0] for p in poligono) / len(poligono)
    cz = sum(p[1] for p in poligono) / len(poligono)
    # pontas arredondadas em planta: a seção encolhe no último trecho de cada lado
    r = 0.040
    xs = [-meia + r * (1 - math.cos(a)) for a in np.linspace(0, math.pi / 2, 5)]
    xs = xs[:-1] + list(np.linspace(-meia + r, meia - r, 9)) + [-v for v in xs[:-1][::-1]]
    dz = lambda x: P.get('curva', 0.0) * (x / meia) ** 2            # as pontas ficam um pouco mais altas que o meio
    aneis = []
    for x in xs:
        ex = abs(x) - (meia - r)
        e = 1.0 if ex <= 0 else math.sqrt(max(0.0, 1 - (ex / r) ** 2)) * 0.78 + 0.22
        aneis.append([Vector((x, cy + (y - cy) * e, cz + (z - cz) * e + dz(x))) for y, z in poligono])
    m = Malha()
    m.varrer(aneis, lambda i, j: 0)
    # pés: blocos largos entre a tampa e a barriga da lâmina, junto às pontas; a base fica só onde há tampa
    F = P['pe']

    def z_tampa(x, y):
        q = tampa((x, y, 3.0), (0, 0, -1), 6)
        return q.z if q is not None else None

    for s in (-1, 1):
        xc = s * (meia - F['margem'] - F['larg'] / 2)
        topo_y = [yz(u * c, -0.4 * float(np.interp(u, us, yt)))[0] for u in (F['u0'], F['u1'])]
        topo_z = [yz(u * c, -0.4 * float(np.interp(u, us, yt)))[1] + 0.016 + dz(xc) for u in (F['u0'], F['u1'])]
        sobre = [y for y in np.linspace(topo_y[0], topo_y[1], 24) if z_tampa(xc, y) is not None]
        if not sobre:
            continue
        ya, yb = max(topo_y[0] + 0.015, min(sobre) + 0.008), min(topo_y[1] - 0.020, max(sobre) - 0.014)
        za, zb = z_tampa(xc, ya), z_tampa(xc, yb)
        za = (za if za is not None else z_le - 0.10) - 0.014
        zb = (zb if zb is not None else z_le - 0.10) - 0.014
        pe = [(ya, za), (yb, zb), (topo_y[1], topo_z[1]), (topo_y[0], topo_z[0])]
        m.prisma(pe, xc - F['larg'] / 2, xc + F['larg'] / 2, 0)
    return m.objeto(P['nome'], [cor, PRETO], colecao)


def aerofolio_astra(K, P, colecao, cor):
    """Aerofólio do Astra G (desenho próprio, no estilo do de fábrica): uma peça só, em arco. Uma lâmina fina e
    ligeiramente abaulada, com a planta curvada para a frente nas pontas, que desce nas duas extremidades em
    suportes integrados (a mesma seção varrida por um caminho em U invertido, sem emenda entre lâmina e suporte)
    até pousar nos cantos da tampa. Sob a lâmina fica uma folga: por ela se vê o vidro e a tampa.
    A altura sai da medição (maior elevação de tampa ou vidro sob a peça) e os pés pousam onde há tampa."""
    # superfícies sob a peça: tampa, vidro e também a borracha preta que contorna o vidro (ela fica um pouco acima da tampa)
    raio = Raio(['Tampa_Porta_Malas', 'Carroceria', 'Teto', 'Cabine'] + glass_nomes() + [o.name for o in bpy.data.objects if o.name.startswith('Fixo_Plastico_Preto')])
    tampa = Raio([K['tampa']])
    pts = mundo(bpy.data.objects[K['tampa']])
    y_min, y_max = float(pts[:, 1].min()), float(pts[:, 1].max())

    def z_sup(x, y):
        q = raio((x, y, 3.0), (0, 0, -1), 6)
        return q.z if q is not None else None

    def z_tampa(x, y):
        q = tampa((x, y, 3.0), (0, 0, -1), 6)
        return q.z if q is not None else None

    def faixa_tampa(x):
        """(y onde a tampa começa, y onde termina) nessa posição lateral."""
        ys = [float(y) for y in np.arange(y_min, y_max, 0.004) if z_tampa(x, y) is not None]
        return (min(ys), max(ys)) if ys else (None, None)

    c, esp, esp_pe = P['corda'], P['esp'], P['esp_pe']
    ang = math.radians(P['passo'])
    ca, sa = math.cos(ang), math.sin(ang)
    Y = Vector((0, ca, -sa))                               # direção da corda (o bordo de fuga fica mais baixo)
    _, fim0 = faixa_tampa(0.0)
    y_te = fim0 + P['balanco']                             # o bordo de fuga acompanha o fim da tampa
    y_ref = y_te - c / 2                                   # meio da corda da lâmina
    # posição lateral dos pés: o mais para fora em que ainda há tampa debaixo da peça inteira
    meia_tampa = float(np.abs(pts[:, 0]).max())
    xf = None
    for x in np.arange(meia_tampa - 0.03, 0.3, -0.01):
        ini, fim = faixa_tampa(x)
        if ini is None:
            continue
        # onde a tampa aparece de fato (o vidro cobre o começo dela nas laterais): a partir dali o pé pode pousar
        livre = next((float(y) for y in np.arange(ini, fim, 0.004)
                      if (z_sup(x, y) is not None and abs(z_sup(x, y) - z_tampa(x, y)) < 0.002)), ini)
        ya = max(y_ref - c / 2 - P['flare'], livre + 0.014)
        if all(z_tampa(x + dx, y) is not None for dx in (-esp_pe * 0.6, esp_pe * 0.6) for y in (ya, y_te - 0.02)):
            xf, y_pe_a = float(x), ya
            break
    if xf is None:
        xf, y_pe_a = meia_tampa - 0.08, y_ref - c / 2
    dy = lambda x: -P['curva_planta'] * (x / xf) ** 2     # as pontas ficam mais para a frente (acompanha a traseira)
    # altura da lâmina: acima de tudo (tampa e vidro) que há sob a sua projeção
    z_b = -1e9
    for x in np.linspace(-xf, xf, 17):
        for y in np.linspace(y_ref - c / 2, y_te, 8):
            z = z_sup(x, y + dy(x))
            if z is not None:
                z_b = max(z_b, z + P['folga'] + 0.45 * esp / ca + (y - y_ref) * (sa / ca))
    arco = lambda x: P['arco'] * (1 - (x / xf) ** 2)
    z_pe = min(z for z in (z_tampa(xf + dx, y) for dx in (-esp_pe / 2, esp_pe / 2) for y in (y_pe_a, y_te - 0.02)) if z is not None) - 0.030
    R = P['raio']
    # caminho em U invertido no plano XZ: pé esquerdo, curva, lâmina, curva, pé direito
    cam = []
    for z in np.linspace(z_pe, z_b + arco(-xf) - R, 6)[:-1]:
        cam.append((-xf, z))
    for a in np.linspace(math.pi, math.pi / 2, 9):
        cam.append((-xf + R + R * math.cos(a), z_b + arco(-xf + R) - R + R * math.sin(a)))
    for x in np.linspace(-xf + R, xf - R, 15)[1:-1]:
        cam.append((x, z_b + arco(x)))
    for a in np.linspace(math.pi / 2, 0, 9):
        cam.append((xf - R + R * math.cos(a), z_b + arco(xf - R) - R + R * math.sin(a)))
    for z in np.linspace(z_b + arco(xf) - R, z_pe, 6)[1:]:
        cam.append((xf, z))
    # seção: u = fração da corda; espessura NACA (arredondada na frente, fina atrás), mais cheia para o lado de fora
    n = 22
    us = (1 - np.cos(np.linspace(0, math.pi, n))) / 2
    yt = 5 * (0.2969 * np.sqrt(us) - 0.1260 * us - 0.3516 * us ** 2 + 0.2843 * us ** 3 - 0.1036 * us ** 4)
    yt = np.clip(yt / yt.max(), 0.0, None)                  # o polinômio dá -1e-17 no bordo de fuga: potência fracionária viraria NaN
    aneis = []
    for i, (x, z) in enumerate(cam):
        a, b = cam[max(i - 1, 0)], cam[min(i + 1, len(cam) - 1)]
        T = Vector((b[0] - a[0], 0, b[1] - a[1])).normalized()
        N = T.cross(Y).normalized()                         # "para cima" na lâmina, "para fora" nos suportes
        w = min(1.0, abs(T.z) ** 2)                         # 0 na lâmina, 1 nos suportes
        e = esp + (esp_pe - esp) * w
        fr = y_pe_a - (y_ref + dy(xf))                      # onde o bordo de ataque do pé começa (relativo ao meio da corda nessa ponta)
        a_ = (-c / 2) * (1 - w) + (fr / ca) * w
        b_ = c / 2
        lip = P['lip'] * (1 - w)
        C = Vector((x, y_ref + dy(x), z))
        enc = yt ** (1 - 0.55 * w)                          # nos suportes a seção fica mais cheia (menos "lâmina")
        cima = [(a_ + u * (b_ - a_), 0.5 * t * e + (lip * suave((u - 0.80) / 0.20))) for u, t in zip(us, enc)]
        baixo = [(a_ + u * (b_ - a_), -0.5 * t * e) for u, t in zip(us, enc)]
        sec = cima + baixo[::-1][1:-1]
        aneis.append([C + Y * p + N * v for p, v in sec])
    m = Malha()
    m.varrer(aneis, lambda i, j: 0)
    return m.objeto(P['nome'], [cor, PRETO], colecao)


# ------------------------------------------------------------------------------------------------ geral
NOMES = {
    'aerofolio': ['Kit_Aerofolio'],
    'aerofolio_classico': ['Kit_Aerofolio_Classico'],
    'parachoque_dianteiro': ['Kit_Para_Choque_Dianteiro'],
    'parachoque_traseiro': ['Kit_Para_Choque_Traseiro'],
    'saias': ['Kit_Saia_Lateral_Esquerda', 'Kit_Saia_Lateral_Direita'],
}
TODAS = ('aerofolio', 'aerofolio_classico', 'parachoque_dianteiro', 'parachoque_traseiro', 'saias')


def limpar(partes):
    """Apaga só os Kit_* das peças que vão ser refeitas (as outras ficam como estão) e devolve a coleção Body_Kit."""
    velhos = {n for p in partes for n in NOMES[p]}
    for o in list(bpy.data.objects):
        if o.name in velhos:
            me = o.data
            bpy.data.objects.remove(o)
            if me.users == 0:
                bpy.data.meshes.remove(me)
    col = bpy.data.collections.get('Body_Kit')
    if col is None:
        col = bpy.data.collections.new('Body_Kit')
        bpy.context.scene.collection.children.link(col)
    return col


def eixos():
    """Posição (y) e raio das rodas dianteira e traseira esquerdas."""
    d = mundo(bpy.data.objects['Roda_Dianteira_Esquerda'])
    t = mundo(bpy.data.objects['Roda_Traseira_Esquerda'])
    return float((d[:, 1].min() + d[:, 1].max()) / 2), float((t[:, 1].min() + t[:, 1].max()) / 2), float((d[:, 2].max() - d[:, 2].min()) / 2)


def glass_nomes():
    """Vidros da carroceria (não as lentes das lanternas): contam como superfície ao medir a altura sob o aerofólio."""
    out = []
    for o in bpy.data.objects:
        if o.type == 'MESH' and not o.name.startswith('Kit_') and any(m and m.name.startswith('Vidro') and 'Lanterna' not in m.name for m in o.data.materials):
            out.append(o.name)
    return out


def construir(carro, partes=None):
    cfg = CARROS[carro]
    partes = tuple(partes or cfg.get('partes', TODAS))
    col = limpar(partes)
    cor = cfg['pintura']
    K = dict(tampa='Tampa_Porta_Malas', raio_tampa=Raio(['Tampa_Porta_Malas', 'Carroceria', 'Teto']),
             raio_sup=Raio(['Tampa_Porta_Malas', 'Carroceria', 'Teto', 'Cabine'] + glass_nomes()))
    feitos = {}
    if any(p in partes for p in ('parachoque_dianteiro', 'parachoque_traseiro', 'saias')):
        K['raio_corpo'] = Raio(corpo_nomes())
        yf, yt, raio_roda = eixos()
    if 'parachoque_dianteiro' in partes:
        P = dict(cfg['frente'], nome='Kit_Para_Choque_Dianteiro')
        S = Superficie(P['objeto'], yf, -1, P['z_ref'], P.get('z_max', 9.0))
        print('frente: abertura', S.n, 'graus; topo', round(float(S.topo[0]), 3), 'base', round(float(S.base[0]), 3))
        feitos['Kit_Para_Choque_Dianteiro'] = para_choque(S, P, 'frente', col, cor)
    if 'parachoque_traseiro' in partes:
        P = dict(cfg['tras'], nome='Kit_Para_Choque_Traseiro')
        S = Superficie(P['objeto'], yt, +1, P['z_ref'], P.get('z_max', 9.0))
        print('traseira: abertura', S.n, 'graus; topo', round(float(S.topo[0]), 3), 'base', round(float(S.base[0]), 3))
        feitos['Kit_Para_Choque_Traseiro'] = para_choque(S, P, 'tras', col, cor)
    if 'saias' in partes:
        for lado, nome in ((1, 'Kit_Saia_Lateral_Esquerda'), (-1, 'Kit_Saia_Lateral_Direita')):
            P = dict(cfg['saia'], nome=nome)
            feitos[nome] = saia_lateral(K, P, lado, col, cor, yf, yt)
    if 'aerofolio' in partes:
        P = dict(cfg['asa'], nome='Kit_Aerofolio')
        feitos['Kit_Aerofolio'] = aerofolio(K, P, col, cor)
    if 'aerofolio_classico' in partes:
        P = dict(cfg['asa2'], nome='Kit_Aerofolio_Classico')
        modelo = {'astra_g': aerofolio_astra}.get(P.get('modelo'), aerofolio_classico)   # o Astra tem desenho próprio
        feitos['Kit_Aerofolio_Classico'] = modelo(K, P, col, cor)
    bpy.context.view_layer.update()           # sem isso o exportador não enxerga os objetos recém-criados
    for n, o in feitos.items():
        o.data.calc_loop_triangles()
        print(n, len(o.data.polygons), 'faces', len(o.data.loop_triangles), 'triangulos')
    return feitos


def run(carro, exportar=True, partes=None):
    cfg = CARROS[carro]
    feitos = construir(carro, partes)
    if exportar:
        out = os.path.join(C['REPO'], 'blender', 'export', cfg['glb'])
        print('glb', C['exportar'](out, cfg.get('tipos_glb', ('MESH',))))
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(C['REPO'], 'blender', cfg['blend']), compress=True)
    return feitos
