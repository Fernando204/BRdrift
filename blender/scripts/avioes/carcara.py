"""
Carcará X-330: acrobático biposto de asa baixa, com as proporções do Extra 330LT/LC (7 m de comprimento, 8 m de envergadura,
2,62 m de altura, perfil simétrico, ailerons em quase toda a asa, hélice de três pás, bequilha na cauda).
Descrito em linha de voo: no chão ele fica de nariz para cima (o jogo apoia as três rodas).

    blender -b -P blender/scripts/avioes/carcara.py -- [pasta das fotos]
"""
import os
import sys
import math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from comum import *

limpar()
raiz = vazio('Carcara')
EST = [
    (2.02, .30, 1.62, 1.04, 1.33, 2.3, 2.3), (1.95, .37, 1.68, .97, 1.33, 2.4, 2.4), (1.6, .43, 1.755, .86, 1.32, 2.5, 2.6), (1.0, .455, 1.80, .80, 1.30, 2.5, 2.8),
    (.55, .46, 1.815, .78, 1.29, 2.5, 2.8), (0, .46, 1.80, .77, 1.29, 2.5, 2.8), (-.8, .44, 1.79, .79, 1.30, 2.5, 2.7), (-1.6, .385, 1.77, .85, 1.32, 2.4, 2.6),
    (-2.4, .30, 1.71, .95, 1.35, 2.3, 2.5), (-3.2, .205, 1.64, 1.07, 1.38, 2.2, 2.4), (-4.1, .10, 1.57, 1.20, 1.40, 2.1, 2.2), (-4.75, .03, 1.52, 1.32, 1.42, 2, 2),
]
M, P = fuselagem(EST, n=44, m=90)
fus = M.objeto('Fuselagem', raiz, angulo=40)
# pintura: raio que nasce no nariz e abre para a cauda, com um filete paralelo
recortar(fus, [[(2.02, 1.18), (2.02, 1.30), (-.6, 1.42), (-.6, .60), (.2, .60)], [(-.6, .60), (-.6, 1.42), (-4.75, 1.56), (-4.75, 1.0)]], 'zy', 'Faixa')
recortar(fus, [[(2.0, 1.345), (2.0, 1.375), (-.6, 1.50), (-.6, 1.46)], [(-.6, 1.46), (-.6, 1.50), (-4.6, 1.62), (-4.6, 1.60)]], 'zy', 'Branco')
# abertura da cabine sob a capota: vira vidro na casca (não se vê) e o interior aparece
recortar(fus, [[(.33, .62), (.33, -1.95), (-.33, -1.95), (-.33, .62)]], 'xz', 'Vidro', lambda c: c['y'] > 1.6)
bm_me = fus.data
import bmesh as _b
bm = _b.new()
bm.from_mesh(bm_me)
iv = bm_me.materials.find('Vidro')
_b.ops.delete(bm, geom=[f for f in bm.faces if f.material_index == iv], context='FACES')
bm.to_mesh(bm_me)
bm.free()

# capota de bolha: uma peça só sobre os dois lugares
C = Malha()
CZ = [(.74, .10, .02), (.66, .23, .12), (.50, .305, .25), (.25, .345, .39), (-.1, .365, .49), (-.6, .37, .515), (-1.1, .36, .47), (-1.55, .32, .35), (-1.9, .25, .20), (-2.12, .15, .08), (-2.2, .06, .01)]
CZ = CZ[::-1]
an = []
for i in range(31):
    z = -2.2 + 2.94 * i / 30
    w, h = pchip([c[0] for c in CZ], [c[1] for c in CZ], z), pchip([c[0] for c in CZ], [c[2] for c in CZ], z)
    base = altura_topo(P, z, w) - .015
    an.append([C.ponto(w * math.cos(t), base + (h + .02) * math.sin(t) ** .85 + (altura_topo(P, z, w * math.cos(t)) - .015 - base) * .5, z) for t in (math.pi * j / 20 for j in range(21))])
C.tiras(an, 'Vidro', fechado=False, inverter=True)
capota = C.objeto('Capota', raiz, angulo=80)
D = Malha()
def moldura(z, esp=.03, mat='Faixa', k=1.012):
    w, h = pchip([c[0] for c in CZ], [c[1] for c in CZ], z), pchip([c[0] for c in CZ], [c[2] for c in CZ], z)
    base = altura_topo(P, z, w) - .015
    pr = None
    for j in range(25):
        t = math.pi * j / 24
        y = base + (h + .02) * math.sin(t) ** .85 + (altura_topo(P, z, w * math.cos(t)) - .015 - base) * .5
        q = [D.ponto(w * math.cos(t) * kk, base + (y - base) * kk, z + dz) for kk, dz in ((k, -esp / 2), (k, esp / 2), (.965, esp / 2), (.965, -esp / 2))]
        if pr:
            for a in range(4):
                D.face((pr[a], pr[(a + 1) % 4], q[(a + 1) % 4], q[a]), mat)
        pr = q
moldura(.42)
moldura(-2.02, .05)
# trilho da capota nas bordas
for s in (-1, 1):
    pr = None
    for i in range(24):
        z = .66 - 2.76 * i / 23
        w = pchip([c[0] for c in CZ], [c[1] for c in CZ], z)
        y = altura_topo(P, z, w)
        q = [D.ponto(s * (w + dx), y + dy, z) for dx, dy in ((.018, -.012), (.018, .022), (-.02, .022), (-.02, -.012))]
        if pr:
            for a in range(4):
                D.face((pr[a], pr[(a + 1) % 4], q[(a + 1) % 4], q[a]), 'Faixa')
        pr = q
for s in (-1, 1):                                                                   # bocas de ar arredondadas
    a_ = [[D.ponto(s * .205 + math.cos(a) * .10 * k, 1.36 + math.sin(a) * .10 * k, z) for a in (2 * math.pi * i / 22 for i in range(22))] for k, z in ((1.14, 1.98), (1.14, 2.05), (1, 2.06), (.9, 2.03))]
    D.tiras(a_, lambda i, j: 'Pintura' if i < 2 else 'Preto')
    D.tampa(a_[0], 'Pintura')
    D.tampa(a_[-1], 'Preto')
D.caixa((0, 1.02, 1.96), (.22, .09, .12), 'Preto')
for x in (.12, -.12):
    D.tubo((x, .86, 1.35), (x, .72, 1.12), .045, .045, 'MetalEscuro', 12)          # escapamentos
D.tubo((0, 1.79, -2.5), (0, 1.98, -2.62), .008, .005, 'Preto', 6)
luz(D, (0, 1.42, -4.8), .03, 'LuzBranca')
detalhes = D.objeto('Detalhes', raiz)

# ------------------------------------------------------------ asas: bordo de ataque quase reto, ponta reta
SEC = [(.34, .72, 1.00, 1.78, .15, 0), (3.93, .36, 1.05, .86, .125, 0)]
for l, n in ((1, 'E'), (-1, 'D')):
    asa('Asa_' + n, SEC, raiz, [('Aileron_' + n, .95, 3.82)], .70, lado=l, camber=0,
        faixa=lambda s: 'Faixa' if 1.35 < s < 1.75 else 'Branco' if 1.75 <= s < 1.9 else 'Faixa' if s > 3.4 else 'Pintura')
A = Malha()
for s in (1, -1):                                                                    # triângulos de referência nas pontas
    for a, b in (((s * 3.98, 1.05, .1), (s * 4.14, 1.05, -.95)), ((s * 4.14, 1.05, -.95), (s * 3.98, 1.05, -.45)), ((s * 4.06, 1.5, -.42), (s * 4.02, 1.05, .05)), ((s * 4.06, 1.5, -.42), (s * 4.1, 1.05, -.85))):
        A.tubo(a, b, .008, .008, 'MetalEscuro', 6)
luz(A, (3.99, 1.05, .22), .03, 'LuzVermelha')
luz(A, (-3.99, 1.05, .22), .03, 'LuzVerde')
A.tubo((2.6, .98, .45), (2.6, .98, .78), .011, .007, 'Metal', 8)
acessorios = A.objeto('Acessorios', raiz)

# ------------------------------------------------------------ empenagem
for l, n in ((1, 'E'), (-1, 'D')):
    asa('Estab_' + n, [(.05, -3.42, 1.42, 1.08, .1, 0), (1.55, -3.66, 1.42, .72, .1, 0)], raiz, [('Profundor_' + n, .10, 1.5)], .52, lado=l, camber=0, faixa=lambda s: 'Faixa' if s > 1.05 else 'Pintura')
asa('Deriva', [(1.45, -3.30, 0, 1.52, .1, 0), (2.62, -4.02, 0, .78, .1, 0)], raiz, [('Leme', 1.42, 2.55)], .52, vertical=True, faixa=lambda s: 'Faixa' if s > 1.95 else 'Pintura')

# ------------------------------------------------------------ trem: lâmina em arco com polainas e bequilha
G = Malha()
for a, b, ra, rb in (((.30, .84, .62), (.72, .52, .66), .10, .085), ((.72, .52, .66), (.93, .27, .70), .085, .065)):
    G.tubo(a, b, ra, rb, 'Pintura', 12, chato=.3, eixo=(0, 0, 1))
polaina(G, (.98, .23, .72), .82, .38, .22, 'Pintura')
G.espelhar()
G.tubo((0, 1.24, -4.25), (0, 1.02, -4.55), .022, .018, 'Metal', 8)
G.tubo((0, 1.30, -4.45), (0, 1.02, -4.58), .015, .015, 'Metal', 8)
trem = G.objeto('Trem', raiz)
rodas = [roda('Roda_E', (.98, .19, .72), .19, .13, raiz), roda('Roda_D', (-.98, .19, .72), .19, .13, raiz), roda('Roda_N', (0, .98, -4.58), .075, .045, raiz)]
hel = helice('Helice', (0, 1.33, 2.2), 1.0, 3, raiz, corda=.185, spinner=.20, comp=.42, ponta='Faixa', matSpin='Faixa')

# ------------------------------------------------------------ cabine em tandem: o piloto vai atrás
fo = forro(fus, 'Forro', -2.05, .75, raiz)
I = Malha()
I.caixa((0, .86, -.7), (.42, .03, 2.4), 'MetalEscuro')
banco(I, 0, 1.16, -.52, larg=.44, enc=.46, cabeca=False)
banco(I, 0, 1.24, -1.62, larg=.46, enc=.56)
I.caixa((0, 1.56, .50), (.66, .30, .12), 'Painel')
I.caixa((0, 1.725, .52), (.60, .02, .22), 'Preto')
I.caixa((0, 1.56, -.70), (.64, .32, .08), 'Painel')
I.caixa((0, 1.735, -.66), (.56, .02, .16), 'Preto')
tela(I, (.0, 1.585, -.744), .27, .22, u=(0, .5))
tela(I, (.21, 1.60, -.744), .11, .16, u=(.5, 1))
for x, y in ((-.19, 1.65), (-.19, 1.53), (-.26, 1.59)):
    I.tubo((x, y, -.74), (x, y, -.755), .035, .035, 'Metal', 14)
tela(I, (0, 1.58, .435), .3, .2, u=(0, .5))
for z in (.3, -.95):                                                                 # manetes na lateral esquerda
    I.tubo((.36, 1.42, z), (.34, 1.52, z + .05), .01, .01, 'Metal', 8)
    I.tubo((.34, 1.52, z + .05), (.31, 1.53, z + .05), .024, .024, 'LuzVermelha', 10)
for z in (-.62, -1.72):                                                              # cintos
    for x in (.09, -.09):
        I.caixa((x, 1.52 + (.08 if z < -1 else 0), z + .075), (.045, .42, .012), 'LuzVermelha')
interior = I.objeto('Interior', raiz, angulo=35)
manches = []
for nome, z in (('Manche_E', -1.22), ('Manche_D', -.14)):
    V = Malha()
    V.tubo((0, .92, z), (0, 1.40, z + .02), .013, .012, 'Metal', 10)
    V.tubo((0, 1.38, z + .02), (0, 1.52, z + .03), .021, .017, 'Preto', 10)
    manches.append(V.objeto(nome, raiz, (0, .92, z)))
vazio('Olho', (0, 1.99, -1.52), raiz)
vazio('Banco_Piloto', (0, 1.24, -1.62), raiz)
vazio('Porta', (1.35, 0, -1.7), raiz)

lods(raiz, [fo, interior, *manches, hel], finos=[detalhes, acessorios])
print('TRIANGULOS', triangulos())
exportar(os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../export/carcara.glb')))
a = argumentos()
if a:
    for ob in bpy.data.objects:
        ob['_m'] = 0
    fotografar(a[0], 'carcara', [((5.5, 3, 6.5),), ((-8, 1.8, -.8),), ((5.5, 4, -7.5),), ((0, 1.6, 8.5),), ((0, 1.99, -1.52), (0, 1.75, 1.4), 20)], alvo=(0, 1.2, -1))
