# Refaz a lataria externa do Chevette SL no .blend do carro (rodas, interior e body-kit ficam como estão).
#
#   blender -b blender/backups/chevette_antes_sl_1989.blend --python blender/scripts/chevette/construir.py -- <saída>.blend [<saída>.glb]
# Depois: copiar para blender/chevette.blend e blender/export/chevette.glb; npm run optimize:chevette, npm run lods, npm run embed, npm run build.
#
# A forma vem de superficie.py; aqui ficam os recortes de cada chapa, os vidros, as borrachas, os para-choques e os acabamentos.
# Medidas tiradas de fotos de um SL/E 1989 e de dois SL 1989 (perfil, frente, traseira e vistas de três quartos).
import bpy, bmesh, math, os, sys
import numpy as np
from mathutils import Matrix, Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import superficie as S
from superficie import Malha, chapa, perfilado, polilinha, rala, normal, Lado, Cima, Volta, Ponta, raio

PINT, ESC, BOR, PLA, FOS, CRO = 'Pintura_Branca', 'Interno_Escuro', 'Borracha_Preta', 'Plastico_Preto', 'Plastico_Preto_Fosco', 'Cromado'
FRENTE, TRAS = Ponta(-1), Ponta(1)
A = np.array
objetos = {}          # nome -> (coleção, Malha)


def guarda(nome, colecao, malha):
    if nome in objetos: objetos[nome][1].mais(malha)
    else: objetos[nome] = (colecao, malha)


def dos_dois_lados(nome, colecao, malha):
    """nome com {}: Esquerda/Esquerdo no lado +X e o espelho no outro (g: gênero do nome)."""
    i = nome.index('{}') + 2; g = nome[i]; nome = nome[:i] + nome[i + 1:]
    esq, dir = ('Esquerda', 'Direita') if g == 'a' else ('Esquerdo', 'Direito')
    guarda(nome.format(dir), colecao, malha.espelho()); guarda(nome.format(esq), colecao, malha)


def perto(curva, p, eixos=(0, 1, 2)):
    return int(np.argmin(np.linalg.norm(curva[:, eixos] - A(p, float), axis=1)))


def entre(curva, i, j):
    """Trecho de uma linha fechada, do ponto i ao j, no sentido dela."""
    n = len(curva); return curva[[k % n for k in range(i, (j if j > i else j + n) + 1)]]


def lado(v, passo=.03, **k): return Lado.de(rala(polilinha(v, False, **k), passo))
def junta(*t): return np.vstack([p if i == 0 else p[1:] for i, p in enumerate(t)])


# ------------------------------------------------------------------------------------------------ linhas mestras
def moldura(sx, zb, zt, tx, rb, rt):
    x = np.linspace(-1, 1, 9)
    v = [(-sx, zb(1), rb)] + [(a * sx, zb(abs(a))) for a in x[1:-1]] + [(sx, zb(1), rb), (tx, zt(1), rt)] + [(-a * tx, zt(abs(a))) for a in x[1:-1]] + [(-tx, zt(1), rt)]
    return polilinha(v, True, 9)

q = rala(moldura(.648, lambda a: .932 - .028 * a * a, lambda a: 1.268 - .030 * a * a, .505, .040, .055), .02, True)
WS = raio(np.c_[q[:, 0], np.full(len(q), -1.02), q[:, 1]], (0, 1, 0), 1.2, True)
q = rala(moldura(.660, lambda a: .966 - .010 * a * a, lambda a: 1.262 - .030 * a * a, .528, .045, .060), .02, True)
RW = raio(np.c_[q[:, 0], np.full(len(q), 1.62), q[:, 1]], (0, -1, 0), 1.2, True)

DLO2 = rala(polilinha([(-.815, .850, .012), (-.352, 1.272, .13), (.700, 1.279, .17), (1.088, .874, .055), (.29, .868), (-.30, .861)], True, 12), .02, True)
DLO = Lado.de(DLO2)
wB, wT = perto(WS, (.640, .918), (0, 2)), perto(WS, (.492, 1.228), (0, 2))
rB, rT = perto(RW, (.652, .972), (0, 2)), perto(RW, (.513, 1.222), (0, 2))
w1 = perto(WS, (.605, .9065), (0, 2)); r1 = perto(RW, (.605, .957), (0, 2))
dF, dA, dC, dJ, dM = (perto(DLO, p, (1, 2)) for p in ((-.813, .8515), (-.290, 1.273), (.735, 1.250), (1.076, .900), (.290, .868)))

CAPO_X, TAMPA_X, NARIZ_Z, LIP_Z = .637, .690, .693, .783


class Fuso:
    """(x, ângulo) em torno de um eixo transversal: capô com o bico, tampa traseira com a face de trás."""
    def __init__(self, y, z, r): self.y, self.z, self.r = y, z, r
    def para(self, p): return np.c_[p[:, 0], np.arctan2(p[:, 2] - self.z, (p[:, 1] - self.y)) * -self.r]
    def de(self, q):
        t = q[:, 1] / -self.r
        return raio(np.c_[q[:, 0], np.full(len(q), self.y), np.full(len(q), self.z)], np.c_[0 * t, np.cos(t), np.sin(t)], 1.1)

fCapo, fTampa = Fuso(-1.72, .60, .45), Fuso(1.62, .70, .32)


def corte_x(fuso, x, p0, p1, n):
    """Linha na superfície no plano x, do ponto p0 ao p1 (y, z)."""
    a, b = (math.atan2(p[1] - fuso.z, p[0] - fuso.y) for p in (p0, p1))
    r = fuso.de(np.c_[np.full(400, x), np.linspace(a, b, 400) * -fuso.r]); return rala(r, 1 / n)


AWS, ARW = S.aneis(WS, (.008, .015, .023, .034, .048)), S.aneis(RW, (.008, .015, .023, .034, .048))

# ------------------------------------------------------------------------------------------------ lataria
def na_ponta(ponta, us, z): us = np.atleast_1d(us); return ponta.de(np.c_[us, np.broadcast_to(z, us.shape)])
def u_do_y(ponta, y, z): return float(ponta.para(Lado.de(A([[y, z]])))[0, 0])

YF, YT = -1.912, 1.862
def yF(z): return YF + .26 * np.maximum(np.asarray(z, float) - .57, 0)          # a borda de trás da seta acompanha a frente inclinada
narizE = na_ponta(FRENTE, np.linspace(CAPO_X, u_do_y(FRENTE, yF(NARIZ_Z), NARIZ_Z), 9), NARIZ_Z)         # bico do para-lama sobre o farol
capo_lat = corte_x(fCapo, CAPO_X, narizE[0, 1:], (-.945, .885), 30)
capo_tras_x = np.linspace(CAPO_X, -CAPO_X, 41)
capo_tras = Cima.de(np.c_[capo_tras_x, -.976 + .030 * (capo_tras_x / CAPO_X)**2]); capo_lat[-1] = capo_tras[0]
lipE = na_ponta(TRAS, np.linspace(TAMPA_X, u_do_y(TRAS, YT, LIP_Z), 9), LIP_Z)
yL = 1.392
tampa_lat = corte_x(fTampa, TAMPA_X, (yL, .945), lipE[0, 1:], 30); tampa_lat[-1] = lipE[0]
tx = np.linspace(TAMPA_X, -TAMPA_X, 41); tampa_fr = Cima.de(np.c_[tx, 1.480 - (1.480 - yL) * (tx / TAMPA_X)**2]); tampa_fr[0] = tampa_lat[0]; tampa_fr[-1] = tampa_lat[0] * (-1, 1, 1)


def arco(nome, zf, zt, passo=.022):
    """Boca da caixa de roda, da frente para trás."""
    cy, a, b = S.RODA[nome]; t = np.linspace(math.pi, 0, 60)
    v = np.vstack([[(cy - a - .008, zf)], np.c_[cy + a * np.cos(t), S.EIXO_Z + b * np.sin(t)], [(cy + a + .012, zt)]])
    return Lado.de(rala(v, passo))


def aros(nome):
    """Pontos extras em volta da boca, para a aba do para-lama sair redonda."""
    cy, a, b = S.RODA[nome]; t = np.linspace(-.05, math.pi + .05, 64); out = []
    for k in (.010, .022, .034, .046, .060, .078):
        f = 1 + k / .33; out.append(np.c_[cy + a * f * np.cos(t), S.EIXO_Z + b * f * np.sin(t)])
    q = np.vstack(out); return Lado.de(q[q[:, 1] < .80])

def fino(y0, y1):
    """Malha mais fina na ponta do para-lama (y0) que vai abrindo até y1."""
    y = y0 + (y1 - y0) * np.linspace(0, 1, 11)**1.4; a = np.arange(-.36, .50, .016)
    return Volta.de(np.stack(np.meshgrid(y, a), -1).reshape(-1, 2))

arcD, arcT = arco('d', .276, .215), arco('t', .215, .305)
porta_fr = lado([(DLO2[dF, 0], DLO2[dF, 1]), (-.842, .800, .07), (-.857, .69, .1), (-.857, .48, .3), (-.850, .264, .02)], .03)
porta_ba = lado([(-.850, .264), (.262, .264)], .04)
porta_tr = lado([(.262, .264), (.290, .292, .03), (.296, .52, .3), (.296, .74, .2), (DLO2[dM, 0], DLO2[dM, 1])], .03)
cinta_t = entre(DLO, dJ, dM)                                                                       # linha de cintura da janela traseira
cinta_p = entre(DLO, dM, dF)
sold_a = Lado.de(rala(np.vstack([WS[wB, 1:], DLO2[dF]]), .02)); sold_a[0], sold_a[-1] = WS[wB], DLO[dF]
sold_c = Lado.de(rala(np.vstack([DLO2[dJ], (1.20, .926), RW[rB, 1:]]), .025)); sold_c[0], sold_c[-1] = DLO[dJ], RW[rB]
porta_fr[0] = DLO[dF]; porta_tr[-1] = DLO[dM]
zD = np.linspace(NARIZ_Z, .276, 25); cantoD = Lado.de(np.c_[yF(zD), zD]); cantoD[0] = narizE[-1]
cantoT = Lado.de(np.c_[np.full(17, YT), np.linspace(LIP_Z, .315, 17)]); cantoT[0] = lipE[-1]
kD, kT = perto(cantoD, (.506,), (2,)), perto(cantoT, (.583,), (2,))
sold_d = Cima.de(rala(np.vstack([capo_tras[0, :2], WS[w1, :2]]), .02)); sold_d[0], sold_d[-1] = capo_tras[0], WS[w1]
sold_t = Cima.de(rala(np.vstack([RW[r1, :2], tampa_lat[0, :2]]), .02)); sold_t[0], sold_t[-1] = RW[r1], tampa_lat[0]
baseD, baseM, baseT = Lado.de(rala(np.vstack([cantoD[-1, 1:], arcD[0, 1:]]), .04)), Lado.de(rala(np.vstack([arcD[-1, 1:], arcT[0, 1:]]), .04)), Lado.de(rala(np.vstack([arcT[-1, 1:], cantoT[-1, 1:]]), .04))

pe = Lado.de(np.c_[np.full(4, -.850), np.linspace(.264, .215, 4)]); pe[0] = porta_fr[-1]                 # emenda do para-lama com a soleira
baseM = Lado.de(rala(np.vstack([arcD[-1, 1:], pe[-1, 1:]]), .04)); baseM[-1] = pe[-1]
soleira = Lado.de(rala(np.vstack([pe[-1, 1:], arcT[0, 1:]]), .06)); soleira[0] = pe[-1]
dos_dois_lados('Paralama_Ponta_{}a', 'Chevette_SL', chapa(Volta, [
    (capo_lat, 'junta'), (sold_d, 'solda'), (entre(WS, w1, wB), 'solda'), (sold_a, 'solda'), (porta_fr, 'junta'), (pe, 'junta'), (baseM[::-1], 'dobra'),
    (arcD[::-1], 'arco'), (baseD[::-1], 'dobra'), (cantoD[kD:][::-1], 'solda'), (cantoD[:kD + 1][::-1], 'dobra'), (narizE[::-1], 'dobra'),
], PINT, (.05, .017), extras=np.vstack([aros('d'), AWS, fino(-1.925, -1.70)]), avesso=ESC))
corpo = chapa(Volta, [
    (porta_ba, 'junta'), (porta_tr, 'junta'), (cinta_t[::-1], 'dobra'), (sold_c, 'solda'), (entre(RW, r1, rB)[::-1], 'solda'), (sold_t, 'solda'), (tampa_lat, 'junta'),
    (lipE, 'dobra'), (cantoT[:kT + 1], 'dobra'), (cantoT[kT:], 'solda'), (baseT[::-1], 'dobra'), (arcT[::-1], 'arco'), (soleira[::-1], 'dobra'), (pe[::-1], 'junta'),
], PINT, (.05, .017), extras=np.vstack([aros('t'), ARW, fino(1.875, 1.66)]), avesso=ESC)
guarda('Carroceria', 'Chevette_SL', corpo); guarda('Carroceria', 'Chevette_SL', corpo.espelho())

# churrasqueira (entre o capô e o para-brisa) e faixa entre o vidro traseiro e a tampa
E = lambda p: p * (-1, 1, 1)
wm = perto(WS, (-.605, .9065), (0, 2)); rm = perto(RW, (-.605, .957), (0, 2))
guarda('Carroceria', 'Chevette_SL', chapa(Cima, [(capo_tras[::-1], 'junta'), (sold_d, 'solda'), (entre(WS, wm, w1)[::-1], 'solda'), (E(sold_d)[::-1], 'solda')], PINT, (.05, .02), extras=AWS, avesso=ESC, fundo=.030))
guarda('Carroceria', 'Chevette_SL', chapa(Cima, [(tampa_fr[::-1], 'junta'), (sold_t[::-1], 'solda'), (entre(RW, rm, r1)[::-1], 'solda'), (E(sold_t), 'solda')], PINT, (.05, .02), extras=ARW, avesso=ESC, fundo=.030))

# painel traseiro (entre as lanternas e atrás do para-choque) e os cantos da frente
LX = .468
uT = np.linspace(-1, 1, 61) * u_do_y(TRAS, YT, .585)
cT = lambda z0, z1: Lado.de(np.c_[np.full(9, YT), np.linspace(z0, z1, 9)])
uL = np.linspace(LX, u_do_y(TRAS, YT, .583), 14)
baixo = na_ponta(TRAS, np.linspace(1, -1, 51) * u_do_y(TRAS, YT, .315), .315); baixo[0], baixo[-1] = cantoT[-1], E(cantoT[-1])
le, li = na_ponta(TRAS, uL, .583), na_ponta(TRAS, np.full(8, LX), np.linspace(.583, LIP_Z, 8))
topo = na_ponta(TRAS, np.linspace(LX, -LX, 25), LIP_Z); d = cT(.583, .315); le[-1] = d[0]; d[-1] = baixo[0]
guarda('Carroceria', 'Chevette_SL', chapa(TRAS, [(le, 'dobra'), (d, 'solda'), (baixo, 'dobra'), (E(d)[::-1], 'solda'), (E(le)[::-1], 'dobra'), (E(li), 'dobra'), (topo[::-1], 'dobra'), (li[::-1], 'dobra')], PINT, (.04, .025), avesso=ESC))
SX = .685
u1 = u_do_y(FRENTE, YF, .40)
def quadro(ponta, u0, u1, z0, z1, n=12, m=9):
    a, b = na_ponta(ponta, np.linspace(u0, u1, n), z0), na_ponta(ponta, np.full(m, u1), np.linspace(z0, z1, m))
    c, d = na_ponta(ponta, np.linspace(u1, u0, n), z1), na_ponta(ponta, np.full(m, u0), np.linspace(z1, z0, m)); return a, b, c, d
a, b, c, d = quadro(FRENTE, SX, u1, .276, .506)
dos_dois_lados('Paralama_Ponta_{}a', 'Chevette_SL', chapa(FRENTE, [(a, 'dobra'), (b, 'solda'), (c, 'dobra'), (d, 'junta')], PINT, (.02, .03), avesso=ESC))
a, b, c, d = quadro(FRENTE, -SX, SX, .272, .506, 41)
guarda('Saia_Dianteira', 'Detalhes_Externos', chapa(FRENTE, [(a, 'dobra'), (b, 'junta'), (c, 'dobra'), (d, 'junta')], PINT, (.05, .03), avesso=ESC))

# capô e tampa
nariz = na_ponta(FRENTE, np.linspace(-CAPO_X, CAPO_X, 41), NARIZ_Z); nariz[-1] = capo_lat[0]; nariz[0] = E(capo_lat[0])
vx = np.linspace(.415, .473, 7); vx = np.r_[-vx[::-1], vx]
f0, f1 = sorted((fCapo.para(Cima.de(A([[.45, -1.90]])))[0, 1], fCapo.para(Cima.de(A([[.45, -.985]])))[0, 1])); vinco = np.vstack([fCapo.de(np.c_[np.full(32, x), np.linspace(f0, f1, 32)]) for x in vx])
bico = np.vstack([fCapo.de(np.c_[np.linspace(-.62, .62, 30), np.full(30, t)]) for t in np.linspace(*sorted((fCapo.para(nariz[20:21])[0, 1], fCapo.para(Cima.de(A([[0, -1.90]])))[0, 1])), 9)[1:-1]])
guarda('Capo', 'Chevette_SL', chapa(fCapo, [(nariz, 'junta'), (capo_lat, 'junta'), (capo_tras, 'junta'), (E(capo_lat)[::-1], 'junta')], PINT, (.05, .022), extras=np.vstack([vinco, bico]), avesso=ESC, fundo=.030))
lip = na_ponta(TRAS, np.linspace(-TAMPA_X, TAMPA_X, 41), LIP_Z); lip[-1] = tampa_lat[-1]; lip[0] = E(tampa_lat[-1])
guarda('Tampa_Porta_Malas', 'Chevette_SL', chapa(fTampa, [(lip[::-1], 'junta'), (E(tampa_lat)[::-1], 'junta'), (tampa_fr[::-1], 'junta'), (tampa_lat, 'junta')], PINT, (.05, .016), avesso=ESC, fundo=.030))

# teto e colunas
sold_at = Lado.de(rala(np.vstack([WS[wT, 1:], DLO2[dA]]), .015)); sold_at[0], sold_at[-1] = WS[wT], DLO[dA]
sold_ct = Lado.de(rala(np.vstack([DLO2[dC], RW[rT, 1:]]), .015)); sold_ct[0], sold_ct[-1] = DLO[dC], RW[rT]
colA = chapa(Lado, [(entre(WS, wB, wT), 'solda'), (sold_at, 'solda'), (entre(DLO, dF, dA)[::-1], 'dobra'), (sold_a[::-1], 'solda')], PINT, (.03, .02), extras=AWS, avesso=ESC)
colC = chapa(Lado, [(sold_ct, 'solda'), (entre(RW, rB, rT)[::-1], 'solda'), (sold_c[::-1], 'solda'), (entre(DLO, dC, dJ)[::-1], 'dobra')], PINT, (.025, .02), extras=ARW, avesso=ESC)
for c in (colA, colC): guarda('Cabine', 'Chevette_SL', c); guarda('Cabine', 'Chevette_SL', c.espelho())
wTm, rTm = perto(WS, (-.492, 1.228), (0, 2)), perto(RW, (-.513, 1.222), (0, 2))
calha = entre(DLO, dA, dC)
guarda('Cabine', 'Chevette_SL', chapa(Cima, [(entre(WS, wT, wTm)[::-1], 'solda'), (sold_at, 'solda'), (calha, 'dobra'), (sold_ct, 'solda'), (entre(RW, rT, rTm), 'solda'),
                                              (E(sold_ct)[::-1], 'solda'), (E(calha)[::-1], 'dobra'), (E(sold_at)[::-1], 'solda')], PINT, (.022, .05), extras=np.vstack([AWS, ARW]), avesso=ESC, fundo=.024))

# portas
dos_dois_lados('Porta_{}a', 'Chevette_SL', chapa(Lado, [(porta_fr, 'junta'), (porta_ba, 'junta'), (porta_tr, 'junta'), (cinta_p, 'dobra')], PINT, (.05, .022), avesso=ESC))

exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'acabamento.py'), encoding='utf-8').read())
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'gravar.py'), encoding='utf-8').read())
