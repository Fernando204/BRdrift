# Body-kits dos carros sem kit próprio (Golf GTI, Civic Type R, Escort XR3, Gol G5, Porsche 930, Mustang 1965 e Saveiro) e as peças a mais do Civic 1996: Kit_*
# independentes na coleção Body_Kit, somadas à lataria (nenhuma malha original é redesenhada). As peças de cada carro estão em kits_carros_pecas.py.
#
#   blender -b blender/<carro>.blend --python blender/scripts/importados/kits_carros.py -- <carro> <saída>.blend [<saída>.glb]
# Depois: copiar para blender/ e blender/export/, npm run optimize:<carro>, node tools/build_vehicle_lods.mjs <carro>, npm run embed, npm run build.
# Rodar de novo só refaz os Kit_*. Se o carro for importado de novo, rodar em seguida.
#
# O encaixe é medido por raios na lataria: contornos dos para-choques, boca das caixas de roda, soleiras, capô e tampa.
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
A = np.array
le = lambda *p: open(os.path.join(AQUI, *p), encoding='utf-8').read()
def trecho(t, a, b): i = t.index(a); return t[i:t.index(b, i)]
BRI, FOS, CARB, ACO, REFL = 'Kit_Preto_Brilho', 'Kit_Preto_Fosco', 'Carbono_Kit', 'Kit_Aco', 'Kit_Refletor'
ESC, GRADE = ACO, 'Grade_Nenhuma'
# as mesmas ferramentas dos kits do Chevette e do Mustang
K, M1, M2 = le('..', 'chevette', 'kit_drift.py'), le('mustang_kits.py'), le('mustang_kits_pecas.py')
exec(trecho(K, 'def unit(', 'exec(open('))
exec(trecho(M1, 'def triangulos(', 'def arvore(')); exec(trecho(M1, 'def toca(', 'CHAPAS =')); exec(trecho(M1, 'class Contorno', 'def volta_de('))
exec(trecho(M1, 'def borracha(', 'exec(open(')); exec(trecho(M2, 'def denso_meia(', 'def moldura(')); exec(trecho(M2, 'def lamina(', '# RTR Spec 5'))
exec(trecho(M2, 'def placa_x(', '# Roush: "aero')); exec(trecho(M2, 'def asa(', '# Roush / Saleen: aero')); exec(trecho(M2, 'def liso(', '# discreto (RTR')); exec(trecho(M2, 'def persianas(', 'dobra ='))

args = sys.argv[sys.argv.index('--') + 1:]; CARRO = args[0]
#          pintura              eixo diant. tras.  raio   frente traseira soleira  boca a boca
MEDIDAS = {
    'golf_gti':     dict(p='Pintura_Golf_GTI', fy=-1.272, ty=1.353, r=.322, pf=.240, pt=.300, ps=.222),
    'civic_type_r': dict(p='Pintura_Type_R',   fy=-1.352, ty=1.387, r=.323, pf=.172, pt=.225, ps=.180),
    'escort_xr3':   dict(p='Pintura_Escort',   fy=-1.226, ty=1.157, r=.293, pf=.222, pt=.345, ps=.225),
    'gol_g5':       dict(p='Pintura_Gol',      fy=-1.127, ty=1.338, r=.317, pf=.245, pt=.345, ps=.262),
    'porsche_930':  dict(p='Pintura_Porsche',  fy=-1.222, ty=1.052, r=.317, pf=.180, pt=.215, ps=.180),
    'mustang':      dict(p='Pintura_Mustang',  fy=-1.432, ty=1.365, r=.3355, pf=.312, pt=.345, ps=.235),
    'saveiro':      dict(p='Pintura_Branca',   fy=-1.4465, ty=1.3035, r=.300, pf=.345, pt=.430, ps=.345),
    'civic_cupe':   dict(p='Pintura_Civic',    fy=-1.396, ty=1.2825, r=.305, pf=.252, pt=.335, ps=.262),
}
# peças de kit feitas por outro script (body_kit.py): ficam como estão
DE_FORA = {'civic_cupe': ('Kit_Aerofolio', 'Kit_Aerofolio_Classico', 'Kit_Saia_Lateral_Direita', 'Kit_Saia_Lateral_Esquerda')}.get(CARRO, ())
m_ = MEDIDAS[CARRO]; PINT, FY, TY, EZ, PF, PT, PS = (m_[k] for k in ('p', 'fy', 'ty', 'r', 'pf', 'pt', 'ps'))
objetos = {}


def guarda(nome, *malhas):
    M = objetos.setdefault('Kit_' + nome, Malha())
    for m in malhas: M.mais(m)


# ------------------------------------------------------------------------------------------------ medidas da lataria
NAO = ('Roda', 'Pneu', 'Freio', 'Pinca', 'Calota', 'Porcas', 'Disco', 'Antena', 'Estudio', 'Kit_', 'Ref_', 'Retrovisor', 'Limpador', 'Alargador_', 'Friso_', 'Setas_', 'Escapamento', 'Aerofolio_Original')
def arvore(filtro):
    P = []; dg = bpy.context.evaluated_depsgraph_get()
    for o in bpy.data.objects:
        if o.type != 'MESH' or o.name.startswith(NAO) or not filtro(o.name): continue
        me = o.evaluated_get(dg).to_mesh(); me.calc_loop_triangles(); v = [o.matrix_world @ x.co for x in me.vertices]
        for t in me.loop_triangles: P += [v[i] for i in t.vertices]
    return BVHTree.FromPolygons(P, [(i, i + 1, i + 2) for i in range(0, len(P), 3)])


def separa(origem, novo, dentro_):
    """Move para um objeto próprio as partes soltas de `origem` cujos vértices passam em dentro_(x, y, z): dá para trocar sem mexer no resto."""
    import bmesh
    if bpy.data.objects.get(novo): return
    o = bpy.data.objects[origem]; c = o.copy(); c.data = o.data.copy(); c.name = novo; n = []
    for col in o.users_collection: col.objects.link(c)
    for ob, fica in ((o, False), (c, True)):
        bm = bmesh.new(); bm.from_mesh(ob.data); resta = set(bm.faces); fora = []; mw = ob.matrix_world
        # as costuras de UV e normal separam vértices que estão no mesmo lugar: as partes são ligadas pela posição
        pos = {}
        for f in bm.faces:
            for v in f.verts: pos.setdefault(tuple(round(k, 4) for k in v.co), []).append(f)
        while resta:
            f = resta.pop(); ilha, pilha = [f], [f]
            while pilha:
                for v in pilha.pop().verts:
                    for g in pos[tuple(round(k, 4) for k in v.co)]:
                        if g in resta: resta.remove(g); ilha.append(g); pilha.append(g)
            if all(dentro_(*(mw @ v.co)) for g in ilha for v in g.verts) != fica: fora += ilha
        bmesh.ops.delete(bm, geom=fora, context='FACES'); bm.to_mesh(ob.data); bm.free(); n.append(len(ob.data.polygons))
    print('separado', origem, n[0], novo, n[1])


# aerofólios de fábrica que vinham na mesma malha de outras peças pretas: separados, saem quando outro é instalado
if CARRO == 'civic_type_r':
    asa_ = lambda x, y, z: y > 1.73 and z > 1.0 and abs(x) < .72
    separa('Fixo_Coloured', 'Aerofolio_Original', asa_); separa('Fixo_BadgeA', 'Aerofolio_Original_Emblemas', asa_)
if CARRO == 'escort_xr3': separa('Fixo_Plastico_Preto', 'Aerofolio_Original', lambda x, y, z: y > 1.68 and z > .80)
if CARRO == 'civic_cupe': separa('Fixo_Plastico_Preto_2', 'Travessa_Dianteira', lambda x, y, z: y < -2.10 and z < .40)        # passaria na frente dos faróis de neblina do kit
CASCO, CAPO = arvore(lambda n: True), arvore(lambda n: n.startswith('Capo'))
def caixa(nome):
    o = bpy.data.objects.get(nome)
    if not o: return None
    v = A([(o.matrix_world @ Vector(c))[:] for c in o.bound_box]); return v.min(0), v.max(0)
lado_x = lambda y, z: toca(CASCO, (2, y, z), (-1, 0, 0))[0]
def topo_z(x, y, t=None):
    z = [toca(t or CASCO, (x + d, y + e, 2.2), (0, 0, -1))[2] for d, e in ((0, 0), (.0007, .0005), (-.004, .004), (-.006 * np.sign(x), -.006))]; return next((v for v in z if not np.isnan(v)), np.nan)        # o raio pode passar entre dois triângulos
alisa = lambda v, n: np.convolve(np.pad(v, n, 'reflect', reflect_type='odd'), (lambda q: q / q.sum())(np.hanning(2 * n + 3)[1:-1]), 'valid')
def mediana(v, n): p = np.pad(v, n, 'edge'); return A([np.nanmedian(p[i:i + 2 * n + 1]) for i in range(len(v))])


GR = np.linspace(0, 180, 37)
def boca_da_roda(cy):
    """Raio da boca da caixa de roda, da frente (0 grau) para trás (180), medido do centro da roda."""
    R = []; rs = np.arange(.30, .50, .004); X = A([[lado_x(cy - math.cos(a) * r, EZ + math.sin(a) * r) for r in rs] for a in np.radians(GR)]); lim = np.nanmax(X) - .12
    for x in X:       # a primeira chapa de fora, vindo da roda (o interior da caixa fica bem mais para dentro)
        k = np.nonzero((x[:-2] > lim) & (x[2:] > lim))[0]; R.append(rs[k[0]] + .002 if len(k) and k[0] else np.nan)
    R = A(R); i = np.arange(len(R)); ok = ~np.isnan(R); return alisa(mediana(np.interp(i, i[ok], R[ok]), 3), 3)


R_ = {'d': boca_da_roda(FY), 't': boca_da_roda(TY)}
print('bocas', {k: (v.min().round(3), v.max().round(3)) for k, v in R_.items()})


def contorno(sent, zs, corta):
    """Contorno do para-choque visto de cima: o ponto mais saliente entre as alturas zs, do centro até y = corta."""
    cy = (FY if sent < 0 else TY) + sent * .10; g = np.radians(np.arange(0, 120, 1.)); r = []
    for a in g:
        d = A([math.sin(a), sent * math.cos(a), 0]); h = A([toca(CASCO, A([0, cy, z]) + d * 2.4, -d)[:2] - (0, cy) for z in zs]); q = np.hypot(h[:, 0], h[:, 1]); r.append(np.nanmax(q) if (~np.isnan(q)).any() else np.nan)
    r = A(r); i = np.arange(len(r)); ok = ~np.isnan(r); r = alisa(mediana(np.interp(i, i[ok], r[ok]), 3), 4); p = np.c_[r * np.sin(g), cy + sent * r * np.cos(g)]
    k = int(np.argmax((p[:, 1] - corta) * sent < 0)); k = k or len(p); p = p[:max(k, 8)]; p[0, 0] = 0
    return Contorno(sent, p, None)


CF, CT = FY - R_['d'][0] - .006, TY + R_['t'][-1] + .006        # onde os para-choques encontram as caixas de roda
BF = contorno(-1, (PF + .006, PF + .02, PF + .035, PF + .05), CF); BT = contorno(1, (PT + .01, PT + .03, PT + .06, PT + .09), CT)
YS = np.linspace(FY + R_['d'][-1] + .012, TY - R_['t'][0] - .012, 41)
PORTA = [caixa(n) for n in ('Porta_Esquerda', 'Porta_Traseira_Esquerda')]
HS = min(max(PORTA[0][0][2] - PS - .004, .03), .075) if PORTA[0] else .06       # a saia não cobre a porta: ela abre livre
def lado_medio(zs): x = A([np.nanmax([lado_x(y, z) for z in zs] + [.5]) for y in YS]); return alisa(mediana(x, 4), 4)
XS, XC = lado_medio(np.linspace(PS + .004, PS + .05, 5)), lado_medio((PS + HS,)); SOLEIRA = lambda y: np.interp(y, YS, XS)
print('contornos', BF.p[0].round(3), BF.p[-1].round(3), BT.p[0].round(3), BT.p[-1].round(3), 'soleira', YS[[0, -1]].round(3), XS.min().round(3), XS.max().round(3), 'altura da saia', round(HS, 3))


def caminho(roda, n=41, z0=None):
    cy, tab = {'d': FY, 't': TY}[roda], R_[roda]; z0 = z0 or PS + .02; a0 = math.degrees(math.asin(np.clip((z0 - EZ) / tab.mean(), 0, .9))); g = np.linspace(a0, 180 - a0, n); r = np.interp(g, GR, tab); a = np.radians(g)
    if a0: return np.c_[cy - np.cos(a) * r, EZ + np.sin(a) * r], np.c_[-np.cos(a), np.sin(a)], g        # soleira mais alta que o eixo: não há trecho reto embaixo
    q = np.c_[cy - np.cos(a) * r, EZ + np.sin(a) * r]; o = np.c_[-np.cos(a), np.sin(a)]; m = 4; h = np.linspace(z0, EZ, m, endpoint=False)
    q = np.vstack([np.c_[np.full(m, q[0, 0]), h], q, np.c_[np.full(m, q[-1, 0]), h[::-1]]]); o = np.vstack([np.tile([-1., 0], (m, 1)), o, np.tile([1., 0], (m, 1))])
    return q, o, np.r_[np.linspace(-20, 0, m, endpoint=False), g, np.linspace(200, 180, m, endpoint=False)[::-1]]


def chapa_x(q):
    x = A([lado_x(y, z) for y, z in q]); k = np.arange(len(x)); x[x < np.nanmax(x) - .13] = np.nan; ok = ~np.isnan(x); return mediana(np.interp(k, k[ok], x[ok]), 2)


def ate_a_porta(roda, w, minimo=.032):
    """Largura do alargador sem avançar sobre as portas."""
    def f(g):
        gg = np.clip(g, 0, 180); a = np.radians(gg); cy = FY if roda == 'd' else TY; qy = cy - np.cos(a) * np.interp(gg, GR, R_[roda]); oy = -np.cos(a); L = np.full(len(np.atleast_1d(g)), 9.)
        for P in PORTA:
            if P is None: continue
            y = P[0][1] if roda == 'd' else P[1][1]; s = 1 if roda == 'd' else -1; k = oy * s > .05
            if (y - cy) * s > 0: L = np.where(k, np.minimum(L, (y - .010 * s - qy) / np.where(k, oy, 1)), L)
        return alisa(np.clip(np.minimum(w(g), L), minimo, None), 3)
    return f


# ------------------------------------------------------------------------------------------------ peças paramétricas
def splitter(nome, mat, ext=.055, canto_=.015, sobe=.0, ate=1.0, esp=.013, base=None):
    """Lâmina sob o para-choque dianteiro; base: material de um degrau entre ele e a lâmina."""
    z = PF - .012
    if base: guarda(nome, lamina(BF, lambda a: [(-.030, PF + .022), (.004, PF + .021), (.014, PF + .013), (.024, z), (.024, z - .006), (-.01, z - .006)], [base] * 5, ate=ate))
    guarda(nome, lamina(BF, labio(lambda a: ext + canto_ * suave(.55, .92, a), z, z - esp, lambda a: sobe * suave(.78, 1.0, a), riser=PF + .010), [mat] * 11, ate=ate))


def aletas_frente(nome, mat, lista, ext, alto=.075):
    for a in lista: guarda(nome, cerca(BF, a, .004, ext, [(0, PF - .012), (1, PF - .012), (.94, PF + .018), (.30, PF + alto), (0, PF + alto + .006)], .006, mat))


def pele(sent, a, z):
    """Ponto do para-choque visto do centro da roda no ângulo a (rad) e altura z, com a direção para fora."""
    cy = (FY if sent < 0 else TY) + sent * .10; d = A([math.sin(a), sent * math.cos(a), 0]); return toca(CASCO, A([0, cy, z]) + d * 2.4, -d), d


def canards(nome, mat, a0, a1, linhas_, larg=.055):
    """Aletas inclinadas nos cantos do para-choque: linhas_ = [(z na frente, z atrás)]."""
    for z0, z1 in linhas_:
        t = np.linspace(0, 1, 15); P, D = zip(*[pele(-1, math.radians(a0 + (a1 - a0) * u), z0 + (z1 - z0) * u**1.3) for u in t]); P, D = A(P), A(D); i = np.arange(15); ok = ~np.isnan(P[:, 0])
        P = np.stack([alisa(np.interp(i, i[ok], P[ok, k]), 2) for k in range(3)], 1); w = larg * np.sin(np.pi * np.clip(.10 + .80 * t, 0, 1))**.7; Z = A([0, 0, 1.])
        L = [P - D * .012, P + D * w[:, None], P + D * w[:, None] + Z * .010, P + D * (w - .004)[:, None] + Z * .010, P + D * (w - .004)[:, None] + Z * .004, P - D * .012 + Z * .004]
        m = perfilado(A(L + L[:1]), mat, A([0, 0, -1.]), tampas=False, vinco=25); m = _para_fora(m); guarda(nome, m, m.espelho())


def saia(nome, mat, estilo, ext=.05):
    """'lamina': aba plana sob a soleira; 'lisa': chapa pintada que desce da soleira, com base preta."""
    b = PS; t = (YS - YS[0]) / (YS[-1] - YS[0]); e = ext * (.55 + .45 * suave(0, .14, t) * (1 - .4 * suave(.88, 1, t))); z = lambda v: np.full(len(YS), v)
    if estilo == 'lamina': L = [(-.05, 0, b + .024), (.003, 0, b + .024), (.007, 0, b + .016), (.011, 0, b + .001), (e - .004, 0, b - .004), (e, 0, b - .008), (e, 0, b - .015), (e - .004, 0, b - .018), (-.10, 0, b - .020)]; mats = [mat] * 8
    else: L = [(-.012, 1, b + HS), (.003, 1, b + HS), (.010, 1, b + HS - .005), (e * .72, 0, b + HS * .45), (e, 0, b + .010), (e + .002, 0, b - .002), (e - .006, 0, b - .010), (e + .010, 0, b - .011), (e + .012, 0, b - .020), (-.10, 0, b - .024)]; mats = [mat] * 6 + [FOS] * 3
    P = A([np.c_[(XC if k else XS) + o, YS, z(v)] for o, k, v in L]); m = perfilado(P, mats, A([1., 0, .3]), tampas=True, vinco=32); guarda(nome, m, m.espelho())


def aleta_da_saia(nome, mat, ext=.05, y=None):
    y = y or YS[-1] - .06; placa_x(nome, [(0, PS - .008), (ext, PS - .008), (ext - .004, PS + .010), (.014, PS + .055), (0, PS + .058)], y, .006, mat, float(SOLEIRA(y)))


def difusor(nome, mat, xs, fundo=.55, larg=.42, alto=.09, ponta=.045, baixo=.055, abas=True, chapa=FOS, luz=False):
    """Aletas verticais e fundo inclinado sob o para-choque traseiro, com um lábio em cada canto."""
    yb = lambda x: float(np.interp(abs(x), BT.p[:, 0][:int(np.argmax(BT.p[:, 0])) + 1], BT.p[:, 1][:int(np.argmax(BT.p[:, 0])) + 1])); zt, z0 = PT + .012, PT - baixo; X = np.linspace(-larg, larg, 21)
    L = [A([(x, yb(x) + dy, z) for x in X]) for dy, z in ((-.045, zt + .020), (.003, zt + .018), (.010, zt + .010), (.010, zt - .004), (.002, zt - .010))]
    L += [A([(x * (1 - .06 * u), yb(x) + .002 - fundo * u, zt - .010 - (zt - .010 - z0 - .012) * (1 - (1 - u)**1.7)) for x in X]) for u in np.linspace(.12, 1, 7)]
    guarda(nome, perfilado(A(L), [mat] * 4 + [chapa] * 7, np.tile(A([0, .8, -.6]), (21, 1)), tampas=True, vinco=35))
    for x in xs:
        for k in ((1, -1) if x else (1,)):
            y = yb(x); q = [(y - .02, zt + .004), (y + .012, zt + .004), (y + ponta - .008, z0 + .050), (y + ponta, z0 + .030), (y + ponta - .010, z0 + .004), (y + ponta - .030, z0), (y - fundo * .85, z0), (y - fundo * .85, z0 + .014), (y - fundo * .3, PT - .012)]
            guarda(nome, solido(q, x * k - .0035, x * k + .0035, mat, .0012))
    if luz: y = yb(0); guarda(nome, solido([(y - .03, zt - .052), (y + .018, zt - .052), (y + .018, zt + .002), (y - .03, zt + .002)], -.040, .040, BRI), solido([(y, zt - .044), (y + .0215, zt - .044), (y + .0215, zt - .006), (y, zt - .006)], -.031, .031, REFL))
    if abas:
        s0 = float(BT.s_do_x(min(larg + .10, BT.p[:, 0].max() - .10))); s = np.linspace(s0, BT.fim, 20); P, N = BT(s); t = (s - s0) / (s[-1] - s0); e = .006 + .030 * suave(0, .35, t); h = PT + .004
        R = [(-.04, h + .012), (.003, h + .012), (.006, h + .003), (e - .003, h), (e, h - .004), (e, h - .010), (e - .003, h - .013), (-.05, h - .013)]
        G = A([np.c_[P + N * np.broadcast_to(o, len(s))[:, None], np.full(len(s), c)] for o, c in R]); m = perfilado(G, mat, np.c_[N, np.full(len(s), .3)], tampas=True, vinco=30); guarda(nome, m, m.espelho())


def alargadores(nome, mat, w, e, estilo='liso', para=True):
    for r in 'dt':
        lg = ate_a_porta(r, lambda g: w + 0 * g)
        if estilo == 'aba': sec, v = [(0, 0), (.12, .12), (.45, .60), (.80, .96), (1, 1)], 40
        elif estilo == 'rebite': sec, v = [(0, .05), (.015, .10), (.27, .10), (.30, .36), (.74, .92), (.80, 1.0), (1, 1.0)], 18
        else: sec, v = [(0, .02), (.06, .08), (.30, .34), (.55, .70), (.80, .93), (.92, 1.0), (1, 1.0)], 40
        alargador(nome, r, lg, lambda g: e + 0 * g, sec, mat, range(10, 176, 23) if para and estilo != 'liso' else (), .14 if estilo == 'rebite' else .42, vinco=v)


def borda(x, y0, y1, dz=.045):
    """y onde a chapa (teto ou tampa) acaba: primeira queda brusca entre y0 e y1."""
    ys = np.arange(y0, y1, .004); z = A([topo_z(x, y) for y in ys]); q = np.nonzero(~(z[3:] > z[:-3] - dz * .35))[0]; return ys[q[0]] if len(q) else y1


def aba_traseira(nome, mat, larg, y0, y1, alto=.03, comp=.09, antes=.13, esp=.013, cai=.45, n=41, ye=None):
    """Prolongamento da borda do teto ou da tampa: nasce rente à chapa e avança para trás. alto: subida da ponta sobre a borda."""
    X = np.linspace(-larg, larg, n); E = ye(np.abs(X)) if ye else alisa(mediana(A([borda(abs(x), y0, y1) for x in X]), 4), 5); C = []
    z_ = lambda x, y: next((z for z in (topo_z(x, y - k * .006) for k in range(12)) if not np.isnan(z)), 1.)
    for x, e in zip(X, E):
        f = 1 - cai * suave(.72, 1.0, abs(x) / larg); a, c = alto * f, comp * f; zb = z_(abs(x), e - .012)
        C.append([(x, e - antes, z_(abs(x), e - antes) - .003), (x, e - antes + .004, z_(abs(x), e - antes) + .003)] + [(x, e - antes * (1 - u), z_(abs(x), e - antes * (1 - u)) + .005 + a * .35 * u**2) for u in (.35, .65, .9)]
                 + [(x, e + c * .5, zb + .005 + a * .66), (x, e + c - .004, zb + .004 + a), (x, e + c, zb + a), (x, e + c - .002, zb + a - esp), (x, e + c * .45, zb + a * .35 - esp - .006), (x, e + .002, zb - .030), (x, e - .030, zb - .020)])
    G = A(C).transpose(1, 0, 2)
    for k in range(len(G)): G[k, :, 2] = alisa(G[k, :, 2], 3)
    guarda(nome, perfilado(G, mat, A([0, .25, 1.]), vinco=40))
    for i, k in ((0, -1), (-1, 1)):
        q = G[:, i]; T = _tri(q[:, 1:]); g = np.cross(q[T[0][1]] - q[T[0][0]], q[T[0][2]] - q[T[0][0]])[0]; guarda(nome, Malha().junta(q, [t if g * k > 0 else t[::-1] for t in T], mat, np.tile(A([k, 0, 0.]), (len(q), 1))))
    return E


def asa_com_pes(nome, mat, larg, corda, z, yf, xp, yp, ang=.18, placas=True, pe=BRI, arvore_=None, cisne=False, meio=0.0):
    """Asa sobre dois pés: xp = x dos pés, yp = (y da frente, y de trás) da base."""
    x = np.linspace(-larg, larg, 41); c = suave(larg * .8, larg * .3, np.abs(x)); asa(nome, mat, x, corda + .03 * c, z - meio * c, yf + 0 * x, ang + .05 * c, .11, .06, gurney=.010)
    zz = lambda X, Y: topo_z(X, Y)
    for k in (1, -1):
        if placas: guarda(nome, solido([(yf - corda - .025, z - .085), (yf + .012, z - .075), (yf + .022, z + .022), (yf - .02, z + .032), (yf - corda - .025, z - .010)], larg * k - .003, larg * k + .003, mat, .0012))
        a, b = yp; za, zb = zz(xp, a) - .008, zz(xp, b) - .008; h = z - corda * .5 * math.sin(ang) - meio * float(suave(larg * .8, larg * .3, xp))
        if cisne: q = [(a, za), (b, zb), (b - .03, zb + .05), (yf - corda * .78, h + .012), (yf - corda * .30, h + .045), (yf - corda * .30, h + .020), (yf - corda * .5, h + .040), (yf - corda * 1.02, h + .020)]
        q = [(a, za), (b, zb), (yf - corda * .28, h + .004), (yf - corda * .72, h - .010)]
        guarda(nome, solido(q, xp * k - .005, xp * k + .005, pe, .0015), solido([(a - .008, za), (b + .008, zb), (b + .008, zb + .014), (a - .008, za + .014)], xp * k - .024, xp * k + .024, pe, .002))


def sobre_capo(dz=0.0):
    def f(q):
        q = np.asarray(q, float); h = .02; z = lambda x, y: A([topo_z(a, b, CAPO) for a, b in zip(x, y)]); x, y = q[:, 0], q[:, 1]; Z = z(x, y); n = np.c_[-(z(x + h, y) - z(x - h, y)) / (2 * h), -(z(x, y + h) - z(x, y - h)) / (2 * h), np.ones(len(q))]; n = unit(np.nan_to_num(n, nan=0.))
        return np.c_[q, np.nan_to_num(Z, nan=np.nanmean(Z)) + dz], n, np.tile(A([0, 0, -1.]), (len(q), 1))
    return f


def guelras(nome, mat, x0, x1, y0, y1, n=5, abre_=.014, incl=.0):
    """Par de saídas de ar com palhetas, em moldura fina colada no capô."""
    for k in (1, -1):
        c = polilinha([(x0 + incl, y0, .014), (x1 + incl, y0, .014), (x1, y1, .014), (x0, y1, .014)], arco=4) * (k, 1); f = sobre_capo(.0025)
        guarda(nome, casca(sobre_capo(.007), denso(borracha(c, .012), .04), mat, furos=[denso(borracha(c, -.004), .04)], grade=(.06, .06), quina=.003, fundo=lambda q: .010), casca(f, denso(borracha(c, .002), .05), FOS, grade=(.05, .05), borda=False))
        persianas(nome, sobre_capo(.004), [((x0 + incl + .002) * k, y0 + .008), ((x0 + .002) * k, y1 - .004)], [((x1 + incl - .002) * k, y0 + .008), ((x1 - .002) * k, y1 - .004)], n, mat, abre_)


def tomada(nome, mat, meia0, meia1, y0, y1, h0=.06):
    """Tomada de ar elevada no capô, aberta para a frente."""
    yc = np.linspace(y0, y1, 17); t = (yc - y0) / (y1 - y0); alt = h0 * (1 - suave(.30, 1, t)) * (1 - .10 * (1 - suave(0, .12, t))) + .002; meia = meia0 + (meia1 - meia0) * t
    U = np.r_[-1, -.98, -.95, -.92, -.89, -.85, -.80, -.5, -.2]; U = np.r_[U, 0, -U[::-1]]; pf = (1 - suave(.80, 1.0, np.abs(U))) * (1 - .10 * U * U); zc = lambda x, y: topo_z(x, y, CAPO)
    G = A([[(u * m, y, zc(u * m, y) + h * p_ - (.006 if abs(u) == 1 else 0)) for y, h, m in zip(yc, alt, meia)] for u, p_ in zip(U, pf)]); guarda(nome, perfilado(G, mat, A([0, 0, 1.]), vinco=50))
    fr = G[:, 0]; den = fr + A([0, .012, -.0075]); den[:, 0] *= .97; base_ = np.c_[den[:, :2], [zc(a, b) + .002 for a, b in den[:, :2]]]; den[:, 2] = np.maximum(den[:, 2], base_[:, 2]); fun = den + A([0, .09, -.004]); fb = base_ + A([0, .09, .002])
    guarda(nome, perfilado(A([fr, fr + (0, -.004, -.003), den, fun]), [mat, mat, FOS], A([0, -1., .2]), vinco=20), perfilado(A([fun, fb]), FOS, A([0, -1., 0])), perfilado(A([base_ + (0, -.004, .001), fb]), FOS, A([0, 0, 1.])))


def cano(pts, r, mat, n=12, passo=.05, raio=.09):
    """Tubo dobrado passando pelos pontos, com as curvas arredondadas."""
    p = [A(q, float) for q in pts]; L = [p[0]]
    for a, b, c in zip(p[:-2], p[1:-1], p[2:]): u, v = unit(a - b), unit(c - b); d = min(raio, np.linalg.norm(a - b) * .45, np.linalg.norm(c - b) * .45); q0, q1 = b + u * d, b + v * d; L += [q0 * (1 - t)**2 + 2 * b * t * (1 - t) + q1 * t * t for t in np.linspace(0, 1, 7)]
    L = A(L + [p[-1]]); T = unit(np.gradient(L, axis=0)); u = unit(np.cross(T[0], (.13, .37, .9))); O = []; a = np.linspace(0, 2 * math.pi, n + 1)
    for t in T: u = unit(u - t * (u @ t)); w = np.cross(t, u); O.append(np.outer(np.cos(a), u) + np.outer(np.sin(a), w))
    m = perfilado((L[:, None] + A(O) * r).transpose(1, 0, 2), mat, A(O)[:, 0], vinco=60); return _para_fora(m)


exec(le('kits_carros_pecas.py'))

# ------------------------------------------------------------------------------------------------ materiais e gravação
for nome, cor, met, rug in ((BRI, .012, 0, .16), (FOS, .016, 0, .72), (ACO, .52, 1, .30), (REFL, None, 0, .25)):
    mt = bpy.data.materials.get(nome) or bpy.data.materials.new(nome); mt.use_nodes = True; bs = next(x for x in mt.node_tree.nodes if x.type == 'BSDF_PRINCIPLED')
    bs.inputs['Base Color'].default_value = (.42, .01, .01, 1) if cor is None else (cor, cor, cor, 1); bs.inputs['Metallic'].default_value = met; bs.inputs['Roughness'].default_value = rug
exec(trecho(M1, "im = bpy.data.images.get('Carbono_Trama')", '# -----'))
exec(trecho(M1, 'def grava(', "if 'Body_Kit'"))
if 'Body_Kit' not in bpy.data.collections: bpy.context.scene.collection.children.link(bpy.data.collections.new('Body_Kit'))
for o in [o for o in bpy.data.objects if o.name.startswith('Kit_') and o.name not in DE_FORA]: bpy.data.objects.remove(o)
for nome, M in objetos.items():
    o = grava(nome, M, 'Body_Kit'); p = M.verts()
    print(f'{nome:40s} {sum(len(f) - 2 for f in M.f):6d} tri', p.min(0).round(3), p.max(0).round(3), 'NaN!' if np.isnan(p).any() else '')
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(args[1]), compress=True)
if len(args) > 2:
    for o in [o for o in bpy.data.objects if o.name.startswith(('Ref_', 'Estudio_'))]: bpy.data.objects.remove(o)        # referências e estúdio ficam só no .blend
    bpy.context.view_layer.update()
    C = {'__name__': 'comum', '__file__': os.path.join(AQUI, 'comum.py')}
    exec(open(C['__file__'], encoding='utf-8').read(), C)
    if CARRO == 'golf_gti': C['texturas_ate'](512)        # como em golf_gti.py: o .blend guarda as texturas inteiras
    print('glb', C['exportar'](os.path.abspath(args[2]), ('MESH', 'EMPTY', 'CURVE', 'FONT')))
