"""
Albatroz AX-300: jato executivo leve com as proporções do Embraer Phenom 300E (15,6 m de comprimento, 15,9 m de envergadura,
5,1 m de altura, asa baixa enflechada com winglets, dois turbofans na cauda, empenagem em T, trem triciclo retrátil).

    blender -b -P blender/scripts/avioes/albatroz.py -- [pasta das fotos]
"""
import os
import sys
import math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from comum import *

limpar()
raiz = vazio('Albatroz')
EST = [
    (6.95, .02, 1.60, 1.54, 1.57, 2, 2), (6.88, .16, 1.73, 1.41, 1.57, 2, 2), (6.6, .34, 1.90, 1.24, 1.57, 2, 2), (6.1, .52, 2.08, 1.06, 1.58, 2.1, 2.1), (5.5, .665, 2.22, .945, 1.60, 2.1, 2.2),
    (5.15, .73, 2.31, .90, 1.62, 2.1, 2.2), (4.55, .80, 2.60, .86, 1.66, 2.0, 2.3), (4.1, .83, 2.72, .85, 1.70, 2.1, 2.3), (3.5, .85, 2.76, .85, 1.74, 2.15, 2.3), (2, .85, 2.77, .85, 1.76, 2.15, 2.3),
    (-2, .85, 2.77, .85, 1.76, 2.15, 2.3), (-3.4, .82, 2.76, .92, 1.80, 2.1, 2.3), (-4.8, .68, 2.72, 1.22, 1.95, 2.1, 2.2), (-6.2, .45, 2.62, 1.68, 2.15, 2, 2), (-7.4, .22, 2.50, 2.08, 2.29, 2, 2), (-8.0, .06, 2.40, 2.26, 2.33, 2, 2),
]
M, P = fuselagem(EST, n=52, m=110)
fus = M.objeto('Fuselagem', raiz, angulo=45)
# barriga e linha de cintura pintadas
recortar(fus, [[(6.95, 1.47), (6.95, .5), (-3.0, .5), (-3.0, 1.32)], [(-3.0, 1.32), (-3.0, .5), (-8.0, 1.6), (-8.0, 2.30)]], 'zy', 'Faixa')
recortar(fus, [[(6.7, 1.50), (6.7, 1.535), (-3.0, 1.385), (-3.0, 1.35)], [(-3.0, 1.35), (-3.0, 1.385), (-7.6, 2.29), (-7.6, 2.25)]], 'zy', 'Metal')
# para-brisa em duas peças grandes e duas janelas de cada lado
FR = lambda c: c['y'] > 2.12
recortar(fus, [[(.035, 5.22), (.46, 5.04), (.53, 4.50), (.05, 4.42)], [(-.035, 5.22), (-.46, 5.04), (-.53, 4.50), (-.05, 4.42)]], 'xz', 'Vidro', FR, [('y', 2.12)])
recortar(fus, [[(4.93, 2.13), (4.42, 2.13), (4.40, 2.47), (4.60, 2.47)], [(4.33, 2.13), (3.98, 2.16), (3.98, 2.38), (4.31, 2.47)]], 'zy', 'Vidro', lambda c: abs(c['x']) > .56, [('x', .56), ('x', -.56)])

D = Malha()
def lateral(pts, mat, alt=.004, s=1, borda=None):
    """Polígono (z, y) encostado na lateral da fuselagem."""
    cz, cy = sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)
    def anel(k, h):
        return [D.ponto(s * (meia_largura(P, cz + (z - cz) * k, cy + (y - cy) * k) + h), cy + (y - cy) * k, cz + (z - cz) * k) for z, y in pts]
    if borda:
        a, b = anel(1.16, .001), anel(1.0, alt + .003)
        D.tiras([a, b], borda, inverter=s > 0)
    rs = [anel(1.0, alt), anel(.66, alt), anel(.33, alt)]
    D.tiras(rs, mat, inverter=s > 0)
    D.tampa(rs[-1], mat, s > 0)
def risco(pts, s=1, esp=.012, mat='Traco', fecha=True):
    pr = None
    P2 = []
    q = pts + pts[:1] if fecha else pts
    for a, b in zip(q, q[1:]):
        n = max(1, int(math.dist(a, b) / .1))
        P2 += [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for i in range(n)]
    P2.append(q[-1])
    for i, (z, y) in enumerate(P2):
        a, b = P2[max(0, i - 1)], P2[min(len(P2) - 1, i + 1)]
        dz, dy = b[0] - a[0], b[1] - a[1]
        l = math.hypot(dz, dy) or 1
        k = [D.ponto(s * (meia_largura(P, z - dy / l * o, y + dz / l * o) + .004), y + dz / l * o, z - dy / l * o) for o in (esp / 2, -esp / 2)]
        if pr:
            f = (pr[0], pr[1], k[1], k[0])
            D.face(f if s < 0 else f[::-1], mat)
        pr = k
for s in (1, -1):
    for k in range(6):
        lateral(arredondado(2.15 - k * .92, 2.10, .40, .30, .12), 'VidroEscuro', s=s, borda='Metal')
porta = arredondado(3.32, 1.76, .72, 1.42, .1)
risco(porta)                                                                          # porta com escada, à esquerda
D.caixa((meia_largura(P, 3.0, 1.75) + .012, 1.75, 3.08), (.02, .03, .16), 'Metal')
risco(arredondado(-1.1, 2.08, .62, .86, .1), s=-1)                                    # saída de emergência sobre a asa
risco(arredondado(-4.35, 1.75, .9, .5, .08), s=1)                                     # bagageiro
risco([(6.1, 1.95), (6.1, 1.2)], fecha=False)
risco([(6.1, 1.95), (6.1, 1.2)], s=-1, fecha=False)
D.caixa((0, 2.86, 1.6), (.02, .2, .26), 'Branco')
D.caixa((0, .77, 2.0), (.02, .16, .24), 'Branco')
for s in (1, -1):
    D.tubo((s * .50, 1.72, 5.95), (s * .60, 1.70, 6.02), .012, .012, 'Metal', 8)
    D.tubo((s * .60, 1.70, 6.0), (s * .60, 1.70, 6.24), .012, .008, 'Metal', 8)
detalhes = D.objeto('Detalhes', raiz)

# ------------------------------------------------------------ asas enflechadas com winglets
SEC = [(.55, 1.72, 1.03, 3.05, .14, 1.5), (1.05, 1.42, 1.05, 2.72, .14, 1.5), (2.7, .62, 1.13, 1.92, .13, .5), (7.35, -1.36, 1.36, .98, .11, -1.5)]
for l, n in ((1, 'E'), (-1, 'D')):
    asa('Asa_' + n, SEC, raiz, [('Flap_' + n, 1.1, 4.85), ('Aileron_' + n, 4.95, 7.0)], .74, lado=l, ponta=False, n=15)
W = Malha()                                                                            # winglet: a ponta da asa sobe em curva
an = []
prs, xs = perfil_naca(.1, .0, n=12)
for i in range(13):
    t = i / 12
    ang = math.radians(78) * min(1, t / .42)
    arc = .55 * min(1, t / .42)
    R_ = .40
    dx, dy = R_ * math.sin(min(ang, math.radians(78))), R_ * (1 - math.cos(min(ang, math.radians(78))))
    if t > .42:
        e = (t - .42) / .58 * .78
        dx, dy = dx + e * math.cos(math.radians(78)), dy + e * math.sin(math.radians(78))
    c = .98 - .52 * t ** .9
    z0 = -1.36 - .72 * t ** 1.25
    nx, ny = -math.sin(ang), math.cos(ang)
    q = [(x, prs(x)[0]) for x in reversed(xs)] + [(x, prs(x)[1]) for x in xs[1:]]
    an.append([W.ponto(7.35 + dx + nx * yy * c, 1.36 + dy + ny * yy * c, z0 - x * c) for x, yy in q])
W.tiras(an, lambda i, j: 'Faixa' if i > 4 else 'Pintura', inverter=True)
W.tampa(an[0], 'Pintura')
W.tampa(an[-1], 'Faixa', True)
W.espelhar()
luz(W, (7.55, 1.42, -1.55), .04, 'LuzVermelha')
luz(W, (-7.55, 1.42, -1.55), .04, 'LuzVerde')
# carenagem asa-fuselagem
an = []
for i in range(17):
    t = i / 16
    z = 2.45 - 5.4 * t
    g = math.sin(math.pi * t) ** .55 if 0 < t < 1 else .02
    an.append([W.ponto(math.cos(a) * (.55 + .52 * g), 1.02 + math.sin(a) * (.12 + .26 * g), z) for a in (2 * math.pi * j / 24 for j in range(24))])
W.tiras(an, 'Faixa')
W.tampa(an[0], 'Faixa')
W.tampa(an[-1], 'Faixa')
winglets = W.objeto('Winglets', raiz)

# ------------------------------------------------------------ empenagem em T
asa('Deriva', [(2.5, -4.75, 0, 3.0, .11, 0), (3.0, -5.65, 0, 2.35, .11, 0), (4.98, -7.0, 0, 1.55, .11, 0)], raiz, [('Leme', 2.95, 4.72)], .72, vertical=True, faixa=lambda s: 'Faixa')
for l, n in ((1, 'E'), (-1, 'D')):
    asa('Estab_' + n, [(.0, -6.95, 5.02, 1.45, .1, 0), (2.72, -7.95, 5.06, .72, .09, 0)], raiz, [('Profundor_' + n, .22, 2.6)], .68, lado=l, camber=0)
T = Malha()
T.torno([(-1.05, .001), (-.8, .09), (-.3, .155), (.35, .15), (.7, .09), (.82, .001)], 'Faixa', (0, 5.02, -7.5), n=20)
luz(T, (0, 5.22, -7.35), .05, 'LuzVermelha')
luz(T, (0, 5.02, -8.57), .035, 'LuzBranca')
T.objeto('Bulbo', raiz)

# ------------------------------------------------------------ turbofans: nacele, boca, ventoinha e bocal
fans = []
for s, n in ((1, 'E'), (-1, 'D')):
    N = Malha()
    c = (s * 1.42, 2.36, -4.35)
    N.torno([(-1.62, .33), (-1.45, .37), (-1.0, .455), (-.3, .525), (.5, .535), (.95, .505), (1.13, .465), (1.17, .43), (1.13, .395), (.9, .375), (.55, .385), (.40, .385)][::-1],
            lambda i, j: 'Preto' if i < 2 else 'Metal' if i < 5 else 'Pintura', c, n=36)
    N.torno([(-1.62, .33), (-1.60, .30), (-1.0, .28)], 'MetalEscuro', c, n=36)
    N.torno([(-1.9, .001), (-1.6, .09), (-1.1, .19), (-1.05, .28)][::-1], 'MetalEscuro', c, n=28)
    N.torno([(.38, .001), (.38, .385)], 'Preto', c, n=30)
    # pilone
    pr = []
    for x, e in ((s * .66, .10), (s * .98, .085)):
        f, xs2 = perfil_naca(.11, 0, n=8)
        pr.append([N.ponto(x, 2.34 + f(q)[k] * 1.9, -3.55 - q * 1.9) for k, seq in ((0, list(reversed(xs2))), (1, xs2[1:])) for q in seq])
    N.tiras(pr, 'Pintura', inverter=s > 0)
    N.objeto('Nacele_' + n, raiz)
    F = Malha()
    F.torno([(.62, .001), (.60, .03), (.52, .075), (.44, .10), (.40, .10), (.40, .001)][::-1], 'MetalEscuro', c, n=20)
    F.caixa((c[0] + .045, c[1], c[2] + .565), (.05, .012, .012), 'Branco')
    for k in range(20):
        a0 = 2 * math.pi * k / 20
        rg = []
        for i in range(5):
            r = .09 + .288 * i / 4
            tor = math.radians(28 + 34 * i / 4)
            h = .046 + .012 * i / 4
            rg.append([F.ponto(c[0] + math.cos(a0) * r - math.sin(a0) * k2 * h * math.sin(tor), c[1] + math.sin(a0) * r + math.cos(a0) * k2 * h * math.sin(tor), c[2] + .44 + k2 * h * math.cos(tor)) for k2 in (-1, 1)])
        F.tiras(rg, 'Ventoinha', fechado=False)
    fans.append(F.objeto('Fan_' + n, raiz, (c[0], c[1], c[2]), soldar=0))

# ------------------------------------------------------------ trem retrátil: cada perna gira na própria articulação
def perna(nome, topo, roda_c, r, larg, base, dupla=0):
    G = Malha()
    G.tubo(topo, (topo[0], roda_c[1] + .22, topo[2]), .055, .055, 'Branco', 12)
    G.tubo((topo[0], roda_c[1] + .3, topo[2]), (topo[0], roda_c[1], roda_c[2]), .036, .036, 'Metal', 12)
    G.tubo((topo[0], topo[1] - .12, topo[2]), (topo[0], topo[1] - .02, topo[2] + (.42 if abs(topo[0]) < .1 else -.35)), .025, .025, 'Metal', 8)
    if dupla:
        G.tubo((-.12, roda_c[1], roda_c[2]), (.12, roda_c[1], roda_c[2]), .03, .03, 'Metal', 10)
    else:
        G.tubo((topo[0], roda_c[1], roda_c[2]), roda_c, .035, .035, 'Metal', 10)
    return G.objeto(nome, raiz, topo, base)
pn = perna('Trem_N', (0, 1.02, 5.05), (0, .22, 5.0), .22, .1, None, dupla=1)
pe = perna('Trem_E', (1.62, 1.02, -.55), (1.44, .28, -.55), .28, .2, None)
pd = perna('Trem_D', (-1.62, 1.02, -.55), (-1.44, .28, -.55), .28, .2, None)
rodas = [roda('Roda_E', (1.42, .28, -.55), .28, .19, pe), roda('Roda_D', (-1.42, .28, -.55), .28, .19, pd)]
R2 = Malha()                                                                           # nariz: rodas gêmeas
for x in (.11, -.11):
    R2.torno([(-.045, .001), (-.05, .11), (-.065, .15), (-.05, .21), (0, .22), (.05, .21), (.065, .15), (.05, .11), (.045, .001)], lambda i, j: 'Metal' if i in (0, 7) else 'Borracha', (x, .22, 5.0), 'x', 24)
rodas.append(R2.objeto('Roda_N', pn, (0, .22, 5.0)))
Q = Malha()                                                                            # vãos do trem, escuros
for c, t in (((0, .90, 4.95), (.3, .02, .7)), ((.95, .775, -.55), (1.0, .02, .5)), ((-.95, .775, -.55), (1.0, .02, .5))):
    Q.caixa(c, t, 'Preto')
vaos = Q.objeto('Vaos_Trem', raiz)

# ------------------------------------------------------------ cabine: comando duplo com três telas; atrás, seis poltronas claras
fo = forro(fus, 'Forro', 2.95, 5.6, raiz, esp=.05)
I = Malha()
I.caixa((0, 1.05, 4.05), (.86, .05, 2.1), 'Forro')
an = [[I.ponto(x * k, 1.76 + (y - 1.76) * k, 2.99) for x, y in ((P(3)[0] * .95 * math.copysign(abs(math.cos(a)) ** .93, math.cos(a)), 1.76 + (.96 if math.sin(a) > 0 else .87) * math.copysign(abs(math.sin(a)) ** .9, math.sin(a))) for a in (2 * math.pi * j / 32 for j in range(32)))] for k in (1, .5)]
I.tiras(an, 'Forro', inverter=True)
I.tampa(an[1], 'Forro', True)
for x in (.36, -.36):
    banco(I, x, 1.46, 3.55, larg=.5, enc=.66)
I.caixa((0, 1.72, 5.0), (1.22, .30, .20), 'Painel')
I.caixa((0, 1.98, 5.0), (.98, .23, .20), 'Painel')
I.caixa((0, 2.105, 4.97), (.90, .025, .28), 'Preto')
I.caixa((0, 1.40, 4.42), (.24, .56, .9), 'Painel')
tela(I, (.325, 1.93, 4.895), .30, .25, u=(0, .5))
tela(I, (0, 1.93, 4.895), .30, .25, u=(.5, 1))
tela(I, (-.325, 1.93, 4.895), .30, .25, u=(0, .5))
for x in (.045, -.045):
    I.tubo((x, 1.68, 4.35), (x, 1.80, 4.40), .010, .010, 'Metal', 8)
    I.caixa((x, 1.81, 4.40), (.06, .035, .05), 'MetalEscuro')
I.caixa((0, 1.72, 4.892), (.5, .05, .012), 'MetalEscuro')
interior = I.objeto('Interior', raiz, angulo=35)
manches = []
for nome, x in (('Manche_E', .36), ('Manche_D', -.36)):
    V = Malha()
    V.tubo((x, 1.66, 4.9), (x, 1.66, 4.42), .018, .018, 'Metal', 10)
    V.tubo((x - .12, 1.66, 4.4), (x + .12, 1.66, 4.4), .019, .019, 'Preto', 10)
    for s in (-1, 1):
        V.tubo((x + s * .12, 1.64, 4.4), (x + s * .15, 1.80, 4.38), .02, .017, 'Preto', 10)
    manches.append(V.objeto(nome, raiz, (x, 1.66, 4.4)))
vazio('Olho', (.36, 2.30, 3.78), raiz)
vazio('Banco_Piloto', (.36, 1.46, 3.55), raiz)
vazio('Porta', (2.0, 0, 3.6), raiz)

lods(raiz, [fo, interior, *manches, *fans, pn, pe, pd, *rodas, vaos], finos=[detalhes])
print('TRIANGULOS', triangulos())
exportar(os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../export/albatroz.glb')))
a = argumentos()
if a:
    for ob in bpy.data.objects:
        ob['_m'] = 0
    fotografar(a[0], 'albatroz', [((11, 4.2, 13),), ((-17, 2.6, -1),), ((11, 6.5, -15),), ((0, 2.4, 19),), ((.36, 2.30, 3.78), (.30, 2.05, 7), 18), ((3.6, 2.4, -1.2), (1.4, 2.3, -4.2))], alvo=(0, 1.9, -.6))
