"""
Sabiá S-172: monomotor de asa alta, com as proporções do Cessna 172S (8,28 m de comprimento, 11 m de envergadura, 2,72 m de
altura, asa de 16,2 m² com montantes, trem triciclo fixo com polainas, hélice de duas pás).

    blender -b -P blender/scripts/avioes/sabia.py -- [pasta das fotos]
"""
import os
import sys
import math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from comum import *

limpar()
raiz = vazio('Sabia')

# ------------------------------------------------------------ fuselagem: z, meia largura, topo, baixo, y da maior largura, expoentes
EST = [
    (2.36, .36, 1.50, .98, 1.25, 2.6, 2.4), (2.28, .43, 1.545, .92, 1.25, 2.8, 2.6), (1.9, .49, 1.585, .80, 1.24, 3.0, 2.8), (1.3, .54, 1.63, .70, 1.22, 3.2, 3.2),
    (1.12, .545, 1.655, .68, 1.22, 3.2, 3.4), (.95, .55, 1.78, .67, 1.22, 3.0, 3.4), (.62, .555, 2.05, .66, 1.24, 3.0, 3.6), (.42, .56, 2.17, .66, 1.25, 3.4, 3.6), (.2, .56, 2.215, .66, 1.25, 4.0, 3.6),
    (-.5, .56, 2.22, .67, 1.25, 4.0, 3.6), (-1.0, .54, 2.18, .72, 1.27, 3.6, 3.4), (-1.35, .50, 2.05, .77, 1.29, 3.0, 3.2), (-1.8, .44, 1.84, .84, 1.31, 2.8, 3.0),
    (-2.6, .33, 1.70, .95, 1.33, 2.6, 2.8), (-3.6, .215, 1.63, 1.07, 1.36, 2.5, 2.6), (-4.6, .11, 1.56, 1.18, 1.38, 2.4, 2.4), (-5.35, .035, 1.49, 1.30, 1.4, 2.2, 2.2),
]
M, P = fuselagem(EST, n=48, m=100)
fus = M.objeto('Fuselagem', raiz, angulo=40)
# faixa decorativa: da capota ao cone de cauda, subindo
recortar(fus, [[(2.3, 1.02), (2.3, 1.16), (-1.0, 1.20), (-1.0, 1.06)], [(-1.0, 1.06), (-1.0, 1.20), (-5.3, 1.46), (-5.3, 1.38)]], 'zy', 'Faixa')
recortar(fus, [[(2.3, .97), (2.3, 1.0), (-1.0, 1.04), (-1.0, 1.01)]], 'zy', 'Faixa')
# vidros: para-brisa (visto de cima), portas, janelas traseiras e o vigia de trás
recortar(fus, [[(.52, .47), (.02, .45), (.02, 1.08), (.50, 1.08)], [(-.02, .45), (-.52, .47), (-.50, 1.08), (-.02, 1.08)]], 'xz', 'Vidro', lambda c: c['y'] > 1.67, [('y', 1.67)])
recortar(fus, [[(.98, 1.50), (.62, 1.93), (.36, 2.07), (-.32, 2.07), (-.36, 1.49)], [(-.44, 1.49), (-.41, 2.06), (-.98, 2.03), (-1.16, 1.56)]], 'zy', 'Vidro', lambda c: abs(c['x']) > .3)
recortar(fus, [[(.36, -1.82), (.42, -1.22), (-.42, -1.22), (-.36, -1.82)]], 'xz', 'Vidro', lambda c: c['y'] > 1.75, [('y', 1.75)])

# contornos de porta, capota e tomadas de ar
D = Malha()
def risco(pts, esp=.008, mat='Traco'):
    for a, b in zip(pts, pts[1:]):
        n = max(1, int(math.hypot(b[0] - a[0], b[1] - a[1]) / .08))
        prev = None
        for i in range(n + 1):
            t = i / n
            z, y = a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t
            x = meia_largura(P, z, y) + .003
            dz, dy = b[0] - a[0], b[1] - a[1]
            l = math.hypot(dz, dy)
            q = (D.ponto(x, y + dz / l * esp / 2, z - dy / l * esp / 2), D.ponto(x, y - dz / l * esp / 2, z + dy / l * esp / 2))
            if prev:
                D.face((prev[0], prev[1], q[1], q[0]), mat)
            prev = q
risco([(1.0, 1.47), (.98, .86), (-.02, .80), (-.42, 1.05), (-.40, 2.08)])
risco([(1.0, 1.47), (.63, 1.96), (.36, 2.1), (-.40, 2.08)])
risco([(1.28, .76), (1.28, 1.56)])
D.caixa((meia_largura(P, .02, 1.3) + .012, 1.33, -.22), (.02, .025, .13), 'Metal')
D.espelhar()
# bocas de ar da capota, dos dois lados do spinner, e a de baixo
for s in (-1, 1):
    an = [[D.ponto(s * .235 + math.cos(a) * .115 * k, 1.30 + math.sin(a) * .085 * k, z) for a in (2 * math.pi * i / 20 for i in range(20))] for k, z in ((1.14, 2.34), (1.14, 2.385), (1, 2.392), (.92, 2.37))]
    D.tiras(an, lambda i, j: 'Pintura' if i < 2 else 'Preto')
    D.tampa(an[0], 'Pintura')
    D.tampa(an[-1], 'Preto')
D.caixa((0, .95, 2.3), (.2, .1, .14), 'Preto')
D.tubo((.16, .82, 1.45), (.18, .56, 1.28), .03, .03, 'MetalEscuro', 12)          # escapamento
D.tubo((0, 2.2, -.55), (0, 2.42, -.75), .008, .004, 'Preto', 6)                  # antenas
D.caixa((.0, 2.27, -.2), (.02, .14, .12), 'Branco')
luz(D, (0, 2.79, -5.33), .035, 'LuzVermelha')
detalhes = D.objeto('Detalhes', raiz)

# ------------------------------------------------------------ asas: seção reta até 2,6 m e afilada até a ponta
SEC = [(.42, .62, 2.225, 1.63, .125, 1.5), (2.6, .62, 2.265, 1.63, .125, 1.5), (5.38, .42, 2.33, 1.13, .12, -1.5)]
for l, n in ((1, 'E'), (-1, 'D')):
    asa('Asa_' + n, SEC, raiz, [('Flap_' + n, .62, 2.62), ('Aileron_' + n, 2.68, 5.1)], .73, lado=l, faixa=lambda s: 'Faixa' if s > 5.12 else 'Pintura')
A = Malha()
A.tubo((.545, .80, .16), (2.62, 2.19, .14), .062, .062, 'Pintura', 14, chato=.42, eixo=(0, 0, 1))   # montante
A.tubo((2.55, 2.12, .14), (2.68, 2.25, .14), .1, .09, 'Pintura', 12, chato=.6, eixo=(0, 0, 1))
A.espelhar()
A.caixa((0, 2.24, -.18), (.9, .09, 1.5), 'Pintura')                                # carenagem do teto entre as asas
luz(A, (5.47, 2.34, .2), .035, 'LuzVermelha')
luz(A, (-5.47, 2.34, .2), .035, 'LuzVerde')
A.tubo((1.9, 2.18, .72), (1.9, 2.18, 1.0), .012, .008, 'Metal', 8)                 # pitot
montantes = A.objeto('Montantes', raiz, bisel=None)

# ------------------------------------------------------------ empenagem
for l, n in ((1, 'E'), (-1, 'D')):
    asa('Estab_' + n, [(.06, -4.28, 1.44, 1.25, .09, 0), (1.72, -4.52, 1.44, .82, .09, 0)], raiz, [('Profundor_' + n, .1, 1.66)], .6, lado=l, camber=0)
asa('Deriva', [(1.42, -3.55, 0, 1.75, .09, 0), (1.85, -4.08, 0, 1.28, .1, 0), (2.74, -4.75, 0, .72, .1, 0)], raiz, [('Leme', 1.52, 2.68)], .62, vertical=True, faixa=lambda s: 'Faixa' if s > 1.95 else 'Pintura')

# ------------------------------------------------------------ trem triciclo fixo
def polainas():
    G = Malha()
    G.tubo((.42, .74, -.42), (1.2, .30, -.42), .075, .05, 'Pintura', 12, chato=.35, eixo=(0, 0, 1))
    polaina(G, (1.27, .25, -.42), .95, .40, .26, 'Pintura')
    G.espelhar()
    G.tubo((0, .78, 1.55), (0, .34, 1.62), .035, .035, 'Metal', 12)
    G.tubo((0, .80, 1.55), (0, .52, 1.59), .055, .055, 'Pintura', 12)
    polaina(G, (0, .24, 1.62), .8, .36, .24, 'Pintura')
    return G.objeto('Trem', raiz)
trem = polainas()
rodas = [roda('Roda_E', (1.27, .21, -.42), .21, .15, raiz), roda('Roda_D', (-1.27, .21, -.42), .21, .15, raiz), roda('Roda_N', (0, .19, 1.62), .19, .13, raiz)]
hel = helice('Helice', (0, 1.27, 2.52), .96, 2, raiz, corda=.15, spinner=.165, comp=.3)

# ------------------------------------------------------------ cabine: dois na frente, dois atrás
fo = forro(fus, 'Forro', -1.85, 1.12, raiz)
I = Malha()
I.caixa((0, .80, -.25), (.80, .05, 2.5), 'Forro')
for x in (.27, -.27):
    banco(I, x, 1.13, -.28)
banco(I, 0, 1.12, -1.22, larg=.98, enc=.5)
I.caixa((0, 1.36, .92), (.99, .46, .24), 'Painel')
I.caixa((0, 1.605, .88), (.84, .03, .34), 'Preto')
I.caixa((0, 1.02, .62), (.16, .5, .34), 'Painel')
tela(I, (.26, 1.41, .795), .34, .25, u=(0, .5))
tela(I, (-.14, 1.41, .795), .34, .25, u=(.5, 1))
for k in range(4):
    I.tubo((.47, 1.28 + k * .085, .80), (.47, 1.28 + k * .085, .785), .03, .03, 'Metal', 12)
I.tubo((.0, 1.2, .8), (.0, 1.2, .68), .012, .012, 'Metal', 8)
I.tubo((.0, 1.2, .69), (.0, 1.2, .66), .03, .03, 'Preto', 12)
I.tubo((-.07, 1.2, .8), (-.07, 1.2, .7), .01, .01, 'Metal', 8)
I.tubo((-.07, 1.2, .71), (-.07, 1.2, .685), .024, .024, 'LuzVermelha', 12)
interior = I.objeto('Interior', raiz, angulo=35)
manches = []
for nome, x in (('Manche_E', .27), ('Manche_D', -.27)):
    V = Malha()
    V.tubo((x, 1.27, .82), (x, 1.27, .52), .014, .014, 'Metal', 10)
    V.tubo((x - .13, 1.27, .5), (x + .13, 1.27, .5), .016, .016, 'Preto', 10)
    for s in (-1, 1):
        V.tubo((x + s * .13, 1.25, .5), (x + s * .155, 1.38, .48), .017, .015, 'Preto', 10)
    manches.append(V.objeto(nome, raiz, (x, 1.27, .5)))
vazio('Olho', (.27, 1.80, -.20), raiz)
vazio('Banco_Piloto', (.27, 1.13, -.28), raiz)
vazio('Porta', (1.6, 0, .1), raiz)

lods(raiz, [fo, interior, *manches, hel], finos=[detalhes])
print('TRIANGULOS', triangulos())
exportar(os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../export/sabia.glb')))
a = argumentos()
if a:
    for ob in bpy.data.objects:
        ob['_m'] = 0
    fotografar(a[0], 'sabia', [((7, 3.2, 8),), ((-9, 1.6, -.5),), ((7, 4.5, -9),), ((0, 1.6, 11),), ((.27, 1.80, -.20), (.27, 1.55, 1.4), 20)], alvo=(0, 1.3, -1.2))
